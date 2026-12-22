package main

import (
	"fmt"
	"log"
	"math"
	"runtime"
	"sync"
	"syscall"
	"time"
	"unicode/utf16"
	"unsafe"
)

// getClipboardText/setClipboardText: must run in the interactive session's
// own process (the capture-helper subprocess) — like SendInput, the
// clipboard is per-session, and a Session 0 service can't read/write the
// logged-in user's clipboard directly.
func getClipboardText() (string, error) {
	r, _, _ := procOpenClipboard.Call(0)
	if r == 0 {
		return "", fmt.Errorf("OpenClipboard failed")
	}
	defer procCloseClipboard.Call()
	h, _, _ := procGetClipboardData.Call(CF_UNICODETEXT)
	if h == 0 {
		return "", nil // clipboard empty or holds a non-text format
	}
	p, _, _ := procGlobalLock.Call(h)
	if p == 0 {
		return "", fmt.Errorf("GlobalLock failed")
	}
	defer procGlobalUnlock.Call(h)
	const maxClipChars = 1 << 20 // 1M UTF-16 units sanity cap
	buf := unsafe.Slice((*uint16)(unsafe.Pointer(p)), maxClipChars)
	n := 0
	for n < maxClipChars && buf[n] != 0 {
		n++
	}
	return string(utf16.Decode(buf[:n])), nil
}

func setClipboardText(text string) error {
	utf16Text, err := syscall.UTF16FromString(text)
	if err != nil {
		return err
	}
	size := len(utf16Text) * 2
	hMem, _, _ := procGlobalAlloc.Call(GMEM_MOVEABLE, uintptr(size))
	if hMem == 0 {
		return fmt.Errorf("GlobalAlloc failed")
	}
	p, _, _ := procGlobalLock.Call(hMem)
	if p == 0 {
		return fmt.Errorf("GlobalLock failed")
	}
	buf := unsafe.Slice((*uint16)(unsafe.Pointer(p)), len(utf16Text))
	copy(buf, utf16Text)
	procGlobalUnlock.Call(hMem)

	r, _, _ := procOpenClipboard.Call(0)
	if r == 0 {
		return fmt.Errorf("OpenClipboard failed")
	}
	defer procCloseClipboard.Call()
	procEmptyClipboard.Call()
	// Ownership of hMem transfers to the system on success — do not free it.
	ret, _, _ := procSetClipboardData.Call(CF_UNICODETEXT, hMem)
	if ret == 0 {
		return fmt.Errorf("SetClipboardData failed")
	}
	return nil
}

func sendInputOnDesktop(hDesk uintptr, inputType string, data map[string]interface{}, sess *RDPSession) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("[RDP] sendInputOnDesktop panic: %v", r)
		}
	}()
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	tidRet, _, _ := procGetCurrentThreadId.Call()
	hOld, _, _ := procGetThreadDesktop.Call(tidRet)
	procSetThreadDesktop.Call(hDesk)
	defer procSetThreadDesktop.Call(hOld)
	injectInput(inputType, data, sess)
}

// postMessageInput envia input via PostMessage — o cursor do usuário NÃO se move.
// Modo silencioso: interação transparente, usuário continua seu trabalho normalmente.
func postMessageInput(inputType string, data map[string]interface{}, sess *RDPSession) {
	defer func() { recover() }()
	if data == nil {
		return
	}
	getFloat := func(k string) float64 {
		if v, ok := data[k]; ok {
			if f, ok2 := v.(float64); ok2 {
				return f
			}
		}
		return 0
	}

	// Calcular coordenadas de tela a partir das coordenadas do canvas
	var monitors []RDPMonitorInfo
	if sess != nil && len(sess.Monitors) > 0 {
		monitors = sess.Monitors
	} else {
		monitors = enumRDPMonitors()
	}
	var screenX, screenY int32
	if sess != nil && sess.MonitorIdx >= 0 && sess.MonitorIdx < len(monitors) {
		m := monitors[sess.MonitorIdx]
		screenX = int32(m.X + int(getFloat("x"))*100/sess.Scale)
		screenY = int32(m.Y + int(getFloat("y"))*100/sess.Scale)
	} else {
		screenX = int32(getFloat("x"))
		screenY = int32(getFloat("y"))
	}

	// Encontrar janela na posição do cursor (POINT empacotado como int64 em x86-64)
	pt := uintptr(uint32(screenX)) | (uintptr(uint32(screenY)) << 32)
	hwnd, _, _ := procWindowFromPoint.Call(pt)
	if hwnd == 0 {
		return
	}

	// Coordenadas relativas à janela (cliente)
	type POINT struct{ X, Y int32 }
	cpt := POINT{screenX, screenY}
	procScreenToClient.Call(hwnd, uintptr(unsafe.Pointer(&cpt)))
	clLP := uintptr(uint16(cpt.X)) | (uintptr(uint16(cpt.Y)) << 16)

	switch inputType {
	case "mousemove":
		procPostMessage.Call(hwnd, WM_MOUSEMOVE, 0, clLP)

	case "mousedown":
		btn := "left"
		if v, ok := data["button"]; ok {
			btn = fmt.Sprintf("%v", v)
		}
		switch btn {
		case "right":
			procPostMessage.Call(hwnd, WM_RBUTTONDOWN, MK_RBUTTON, clLP)
		case "middle":
			procPostMessage.Call(hwnd, WM_MBUTTONDOWN, MK_MBUTTON, clLP)
		default:
			procPostMessage.Call(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, clLP)
		}

	case "mouseup":
		btn := "left"
		if v, ok := data["button"]; ok {
			btn = fmt.Sprintf("%v", v)
		}
		switch btn {
		case "right":
			procPostMessage.Call(hwnd, WM_RBUTTONUP, 0, clLP)
		case "middle":
			procPostMessage.Call(hwnd, WM_MBUTTONUP, 0, clLP)
		default:
			procPostMessage.Call(hwnd, WM_LBUTTONUP, 0, clLP)
		}

	case "scroll":
		delta := int32(getFloat("delta") * -120) // negativo = scroll down no Windows
		wheelWP := uintptr(uint32(delta) << 16)
		scLP := uintptr(uint16(screenX)) | (uintptr(uint16(screenY)) << 16)
		procPostMessage.Call(hwnd, WM_MOUSEWHEEL, wheelWP, scLP)

	case "keydown":
		vk := uint16(getFloat("keyCode"))
		if vk != 0 {
			procPostMessage.Call(hwnd, WM_KEYDOWN, uintptr(vk), 0x00000001)
		}

	case "keyup":
		vk := uint16(getFloat("keyCode"))
		if vk != 0 {
			procPostMessage.Call(hwnd, WM_KEYUP, uintptr(vk), 0xC0000001)
		}
	}
}

var (
	inputArbitrationMu   sync.Mutex
	lastSyntheticX       int
	lastSyntheticY       int
	lastSyntheticTime    time.Time
	lastPhysicalMoveTime time.Time
	procGetCursorPos     = modUser32.NewProc("GetCursorPos")
)

type POINT_COORD struct {
	X int32
	Y int32
}

func isPhysicalUserActive() bool {
	inputArbitrationMu.Lock()
	defer inputArbitrationMu.Unlock()

	var pt POINT_COORD
	r, _, _ := procGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
	if r != 0 {
		curX, curY := int(pt.X), int(pt.Y)
		// Se o cursor moveu e o último input sintético foi há mais de 120ms e a posição é diferente da que nós injetamos:
		if time.Since(lastSyntheticTime) > 120*time.Millisecond {
			dx := curX - lastSyntheticX
			dy := curY - lastSyntheticY
			if dx*dx+dy*dy > 36 { // Mais de 6 pixels de deslocamento físico independente
				lastPhysicalMoveTime = time.Now()
			}
		}
	}

	// Considera usuário físico ativo se moveu fisicamente nos últimos 600ms
	return time.Since(lastPhysicalMoveTime) < 600*time.Millisecond
}

func injectInput(inputType string, data map[string]interface{}, sess *RDPSession) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("[RDP] injectInput panic recovered: %v", r)
		}
	}()
	if data == nil {
		return
	}
	getFloat := func(key string) float64 {
		if v, ok := data[key]; ok {
			if f, ok2 := v.(float64); ok2 {
				return f
			}
		}
		return 0
	}
	var monitors []RDPMonitorInfo
	if sess != nil && len(sess.Monitors) > 0 {
		monitors = sess.Monitors // monitores reais do subprocess (Session 1)
	} else {
		monitors = safeEnumMonitors() // fallback: hardcoded
	}
	switch inputType {
	case "mousemove":
		x := int(getFloat("x"))
		y := int(getFloat("y"))
		vw2, _, _ := procGetSystemMetrics.Call(uintptr(SM_CXVIRTUALSCREEN))
		vh2, _, _ := procGetSystemMetrics.Call(uintptr(SM_CYVIRTUALSCREEN))
		vx2, _, _ := procGetSystemMetrics.Call(uintptr(SM_XVIRTUALSCREEN))
		vy2, _, _ := procGetSystemMetrics.Call(uintptr(SM_YVIRTUALSCREEN))
		totalW := int(vw2)
		totalH := int(vh2)
		offsetX := int(int32(vx2))
		offsetY := int(int32(vy2))
		var realX, realY int
		if sess != nil && sess.MonitorIdx >= 0 && sess.MonitorIdx < len(monitors) {
			m := monitors[sess.MonitorIdx]
			scale := 100
			if sess.Scale > 0 {
				scale = sess.Scale
			}
			realX = m.X + x*100/scale
			realY = m.Y + y*100/scale
		} else {
			scale := 100
			if sess != nil && sess.Scale > 0 {
				scale = sess.Scale
			}
			realX = offsetX + x*100/scale
			realY = offsetY + y*100/scale
		}

		// 1. Atualizar o Segundo Cursor na tela remota com a identidade do operador (AnyDesk Style)
		if globalSecondCursor != nil {
			globalSecondCursor.SetLaser(false)
			globalSecondCursor.Move(realX, realY)
		}

		// 2. Arbitragem AnyDesk:
		// Se o usuário local físico estiver ativamente mexendo no mouse (< 600ms),
		// o operador NÃO disputa o cursor do sistema para não travar o usuário local.
		if isPhysicalUserActive() {
			return
		}

		// 3. Usuário local parou de mexer (>= 600ms):
		// O operador remoto se torna o CONTROLE ABSOLUTO!
		inputArbitrationMu.Lock()
		lastSyntheticX = realX
		lastSyntheticY = realY
		lastSyntheticTime = time.Now()
		inputArbitrationMu.Unlock()

		absX := int(math.Round(float64(realX-offsetX) / float64(totalW) * 65535))
		absY := int(math.Round(float64(realY-offsetY) / float64(totalH) * 65535))
		inp := INPUT_MOUSE_STRUCT{Type: INPUT_MOUSE, Mi: MOUSEINPUT{Dx: int32(absX), Dy: int32(absY), DwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK}}
		procSendInput.Call(1, uintptr(unsafe.Pointer(&inp)), uintptr(unsafe.Sizeof(inp)))

	case "laser":
		x := int(getFloat("x"))
		y := int(getFloat("y"))
		vx2, _, _ := procGetSystemMetrics.Call(uintptr(SM_XVIRTUALSCREEN))
		vy2, _, _ := procGetSystemMetrics.Call(uintptr(SM_YVIRTUALSCREEN))
		offsetX := int(int32(vx2))
		offsetY := int(int32(vy2))
		scale := 100
		if sess != nil && sess.Scale > 0 {
			scale = sess.Scale
		}
		var realX, realY int
		if sess != nil && sess.MonitorIdx >= 0 && sess.MonitorIdx < len(monitors) {
			m := monitors[sess.MonitorIdx]
			realX = m.X + x*100/scale
			realY = m.Y + y*100/scale
		} else {
			realX = offsetX + x*100/scale
			realY = offsetY + y*100/scale
		}
		if globalSecondCursor != nil {
			globalSecondCursor.SetLaser(true)
			globalSecondCursor.Move(realX, realY)
		}

	case "laser_off":
		if globalSecondCursor != nil {
			globalSecondCursor.SetLaser(false)
		}

	case "mousedown", "mouseup":
		x := int(getFloat("x"))
		y := int(getFloat("y"))
		vw2, _, _ := procGetSystemMetrics.Call(uintptr(SM_CXVIRTUALSCREEN))
		vh2, _, _ := procGetSystemMetrics.Call(uintptr(SM_CYVIRTUALSCREEN))
		vx2, _, _ := procGetSystemMetrics.Call(uintptr(SM_XVIRTUALSCREEN))
		vy2, _, _ := procGetSystemMetrics.Call(uintptr(SM_YVIRTUALSCREEN))
		totalW := int(vw2)
		totalH := int(vh2)
		offsetX := int(int32(vx2))
		offsetY := int(int32(vy2))
		var realX, realY int
		scale := 100
		if sess != nil && sess.Scale > 0 {
			scale = sess.Scale
		}
		if sess != nil && sess.MonitorIdx >= 0 && sess.MonitorIdx < len(monitors) {
			m := monitors[sess.MonitorIdx]
			realX = m.X + x*100/scale
			realY = m.Y + y*100/scale
		} else {
			realX = offsetX + x*100/scale
			realY = offsetY + y*100/scale
		}
		if totalW > 0 && totalH > 0 {
			if globalSecondCursor != nil {
				globalSecondCursor.SetLaser(false)
				globalSecondCursor.Move(realX, realY)
			}
			inputArbitrationMu.Lock()
			lastSyntheticX = realX
			lastSyntheticY = realY
			lastSyntheticTime = time.Now()
			inputArbitrationMu.Unlock()

			absX := int(math.Round(float64(realX-offsetX) / float64(totalW) * 65535))
			absY := int(math.Round(float64(realY-offsetY) / float64(totalH) * 65535))
			moveInp := INPUT_MOUSE_STRUCT{Type: INPUT_MOUSE, Mi: MOUSEINPUT{Dx: int32(absX), Dy: int32(absY), DwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK}}
			procSendInput.Call(1, uintptr(unsafe.Pointer(&moveInp)), uintptr(unsafe.Sizeof(moveInp)))
		}
		btn := "left"
		if v, ok := data["button"]; ok {
			btn = fmt.Sprintf("%v", v)
		}
		var flags uint32
		if inputType == "mousedown" {
			if btn == "right" {
				flags = MOUSEEVENTF_RIGHTDOWN
			} else {
				flags = MOUSEEVENTF_LEFTDOWN
			}
		} else {
			if btn == "right" {
				flags = MOUSEEVENTF_RIGHTUP
			} else {
				flags = MOUSEEVENTF_LEFTUP
			}
		}
		inp := INPUT_MOUSE_STRUCT{Type: INPUT_MOUSE, Mi: MOUSEINPUT{DwFlags: flags}}
		procSendInput.Call(1, uintptr(unsafe.Pointer(&inp)), uintptr(unsafe.Sizeof(inp)))

	case "keydown", "keyup":
		inputArbitrationMu.Lock()
		lastSyntheticTime = time.Now()
		inputArbitrationMu.Unlock()

		// Direct Unicode input for typed characters (preserves Portuguese accents, @, ç, etc.)
		if keyStr, ok := data["key"].(string); ok && len([]rune(keyStr)) == 1 {
			r := []rune(keyStr)[0]
			if r >= 32 {
				var flags uint32 = 0x0004 // KEYEVENTF_UNICODE
				if inputType == "keyup" {
					flags |= KEYEVENTF_KEYUP
				}
				inp := INPUT_KEY_STRUCT{Type: INPUT_KEYBOARD, Ki: KEYBDINPUT{WVk: 0, WScan: uint16(r), DwFlags: flags}}
				procSendInput.Call(1, uintptr(unsafe.Pointer(&inp)), uintptr(unsafe.Sizeof(inp)))
				return
			}
		}
		vk := uint16(getFloat("keyCode"))
		if vk == 0 {
			return
		}
		scan, _, _ := procMapVirtualKey.Call(uintptr(vk), 0)
		var flags uint32
		if inputType == "keyup" {
			flags = KEYEVENTF_KEYUP
		}
		inp := INPUT_KEY_STRUCT{Type: INPUT_KEYBOARD, Ki: KEYBDINPUT{WVk: vk, WScan: uint16(scan), DwFlags: flags}}
		procSendInput.Call(1, uintptr(unsafe.Pointer(&inp)), uintptr(unsafe.Sizeof(inp)))
	}
}

