package main

import (
	"runtime"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"
)

var (
	procCreateWindowExW            = modUser32.NewProc("CreateWindowExW")
	procDestroyWindow              = modUser32.NewProc("DestroyWindow")
	procSetWindowPos               = modUser32.NewProc("SetWindowPos")
	procShowWindow                 = modUser32.NewProc("ShowWindow")
	procSetLayeredWindowAttributes = modUser32.NewProc("SetLayeredWindowAttributes")
	procSetWindowDisplayAffinity   = modUser32.NewProc("SetWindowDisplayAffinity")
	procGetLastInputInfo           = modUser32.NewProc("GetLastInputInfo")
	procSendMessageW               = modUser32.NewProc("SendMessageW")
	procPostMessageCursor          = modUser32.NewProc("PostMessageW")
	procGetMessageW                = modUser32.NewProc("GetMessageW")
	procTranslateMessage           = modUser32.NewProc("TranslateMessage")
	procDispatchMessageW           = modUser32.NewProc("DispatchMessageW")
	procFillRect                   = modUser32.NewProc("FillRect")
	procCreateSolidBrush           = modGdi32.NewProc("CreateSolidBrush")
	procCreatePen                  = modGdi32.NewProc("CreatePen")
	procPolygon                    = modGdi32.NewProc("Polygon")
	procRoundRect                  = modGdi32.NewProc("RoundRect")
	procSetTextColor               = modGdi32.NewProc("SetTextColor")
	procSetBkMode                  = modGdi32.NewProc("SetBkMode")
	procTextOutW                   = modGdi32.NewProc("TextOutW")
	procCreateFontW                = modGdi32.NewProc("CreateFontW")
	procEllipse                    = modGdi32.NewProc("Ellipse")
)

const (
	WS_EX_LAYERED     = 0x00080000
	WS_EX_TRANSPARENT = 0x00000020
	WS_EX_TOPMOST     = 0x00000008
	WS_EX_TOOLWINDOW  = 0x00000080
	WS_EX_NOACTIVATE  = 0x08000000
	WS_POPUP          = 0x80000000
	WS_VISIBLE        = 0x10000000
	SS_BITMAP         = 0x0000000E
	STM_SETIMAGE      = 0x0172
	IMAGE_BITMAP      = 0
	SWP_NOSIZE        = 0x0001
	SWP_NOACTIVATE    = 0x0010
	SWP_SHOWWINDOW    = 0x0040
	SWP_HIDEWINDOW    = 0x0080
	LWA_COLORKEY           = 0x00000001
	WDA_EXCLUDEFROMCAPTURE = 0x00000011 // Visível no monitor físico do colaborador, invisível na captura enviada ao operador
	TRANSPARENT_MODE  = 1
	PS_SOLID          = 0
	COLOR_MAGENTA     = 0x00FF00FF // Transparência via ColorKey
	wmAppCursorMove   = 0x8001     // WM_APP + 1: move HWND na própria thread dona (zero deadlock!)
	wmAppCursorQuit   = 0x8002     // WM_APP + 2: destrói HWND e encerra message pump
	wmAppCursorMode   = 0x8003     // WM_APP + 3: alterna bitmap Normal (0) <-> Laser Pointer (1)
)

type LASTINPUTINFO struct {
	CbSize uint32
	DwTime uint32
}

type winMSG struct {
	Hwnd    uintptr
	Message uint32
	WParam  uintptr
	LParam  uintptr
	Time    uint32
	Pt      POINT_COORD
}

// getLocalInputIdleMs retorna quanto tempo (em ms) passou desde o último input físico (mouse/teclado) na máquina
func getLocalInputIdleMs() uint32 {
	var lii LASTINPUTINFO
	lii.CbSize = uint32(unsafe.Sizeof(lii))
	r, _, _ := procGetLastInputInfo.Call(uintptr(unsafe.Pointer(&lii)))
	if r == 0 {
		return 1000 // se falhar, considera livre
	}
	r64, _, _ := procGetTickCount64.Call()
	tc := uint32(r64 & 0xFFFFFFFF)
	if tc >= lii.DwTime {
		return tc - lii.DwTime
	}
	return 0
}

// SecondCursor representa o Segundo Cursor do operador remoto exibido no desktop do cliente (AnyDesk Style).
// A janela HWND vive em uma thread OS dedicada com message loop Win32 (GetMessageW), eliminando
// o deadlock cross-thread de SetWindowPos que travava 100% do input após o primeiro mousemove.
type SecondCursor struct {
	hwnd         uintptr
	hBitmap      uintptr
	hBmpLaser    uintptr
	hOldBmp      uintptr
	hdcMem       uintptr
	operatorName string
	lastMove     time.Time
	targetX      int64
	targetY      int64
	laserMode    int32
	closed       int32
}

func truncateRunes(s string, maxRunes int) string {
	r := []rune(s)
	if len(r) <= maxRunes {
		return s
	}
	return string(r[:maxRunes-1]) + "…"
}

func renderCursorBitmap(hdcScreen uintptr, w, h int, operatorName string, laser bool) uintptr {
	hdcMem, _, _ := procCreateCompatibleDC.Call(hdcScreen)
	hBitmap, _, _ := procCreateCompatibleBitmap.Call(hdcScreen, uintptr(w), uintptr(h))
	hOldBmp, _, _ := procSelectObject.Call(hdcMem, hBitmap)

	hBrushMagenta, _, _ := procCreateSolidBrush.Call(uintptr(COLOR_MAGENTA))
	rect := struct{ left, top, right, bottom int32 }{0, 0, int32(w), int32(h)}
	procFillRect.Call(hdcMem, uintptr(unsafe.Pointer(&rect)), hBrushMagenta)
	procDeleteObject.Call(hBrushMagenta)

	badgeLeft := uintptr(20)
	if laser {
		badgeLeft = uintptr(32)
	}
	// Cores em formato COLORREF (0x00BBGGRR)
	badgeBg := uintptr(0x00280900)     // #000928 (Azul Escuro Spektr)
	badgeBorder := uintptr(0x005E9600) // #00965E (Verde Operacional Spektr)
	if laser {
		badgeBg = uintptr(0x001B1245)     // Fundo escuro avermelhado
		badgeBorder = uintptr(0x004444EF) // #EF4444 borda laser vermelha
	}

	hBrushBadge, _, _ := procCreateSolidBrush.Call(badgeBg)
	hPenBadge, _, _ := procCreatePen.Call(PS_SOLID, 2, badgeBorder)
	oldBrush, _, _ := procSelectObject.Call(hdcMem, hBrushBadge)
	oldPen, _, _ := procSelectObject.Call(hdcMem, hPenBadge)
	procRoundRect.Call(hdcMem, badgeLeft, 10, uintptr(w-2), uintptr(h-4), 14, 14)

	procSetBkMode.Call(hdcMem, TRANSPARENT_MODE)
	procSetTextColor.Call(hdcMem, 0x00FFFFFF)
	fontName, _ := syscall.UTF16PtrFromString("Segoe UI")
	hFont, _, _ := procCreateFontW.Call(
		14, 0, 0, 0, 700, 0, 0, 0, 0, 0, 0, 0, 0, uintptr(unsafe.Pointer(fontName)),
	)
	oldFont, _, _ := procSelectObject.Call(hdcMem, hFont)
	labelText := truncateRunes(operatorName, 26)
	if laser {
		labelText = "LASER · " + truncateRunes(operatorName, 20)
	}
	labelUTF16, _ := syscall.UTF16FromString(labelText)
	procTextOutW.Call(hdcMem, badgeLeft+10, 14, uintptr(unsafe.Pointer(&labelUTF16[0])), uintptr(len(labelUTF16)-1))

	if laser {
		// Anel Laser externo vermelho (#EF4444) + anel interno âmbar (#F59E0B) + ponto central branco
		hBrushNull, _, _ := procCreateSolidBrush.Call(uintptr(COLOR_MAGENTA))
		hPenOuter, _, _ := procCreatePen.Call(PS_SOLID, 3, 0x004444EF)
		procSelectObject.Call(hdcMem, hBrushNull)
		procSelectObject.Call(hdcMem, hPenOuter)
		procEllipse.Call(hdcMem, 2, 2, 28, 28)

		hPenInner, _, _ := procCreatePen.Call(PS_SOLID, 2, 0x000B9EF5)
		procSelectObject.Call(hdcMem, hPenInner)
		procEllipse.Call(hdcMem, 7, 7, 23, 23)

		hBrushDot, _, _ := procCreateSolidBrush.Call(0x00FFFFFF)
		hPenDot, _, _ := procCreatePen.Call(PS_SOLID, 1, 0x004444EF)
		procSelectObject.Call(hdcMem, hBrushDot)
		procSelectObject.Call(hdcMem, hPenDot)
		procEllipse.Call(hdcMem, 12, 12, 18, 18)

		procSelectObject.Call(hdcMem, oldBrush)
		procSelectObject.Call(hdcMem, oldPen)
		procDeleteObject.Call(hBrushNull)
		procDeleteObject.Call(hPenOuter)
		procDeleteObject.Call(hPenInner)
		procDeleteObject.Call(hBrushDot)
		procDeleteObject.Call(hPenDot)
	} else {
		// Seta do ponteiro remoto na cor oficial Spektr (#0E2E9B em BGR = 0x009B2E0E) com contorno branco
		hBrushArrow, _, _ := procCreateSolidBrush.Call(0x009B2E0E)
		hPenArrow, _, _ := procCreatePen.Call(PS_SOLID, 2, 0x00FFFFFF)
		procSelectObject.Call(hdcMem, hBrushArrow)
		procSelectObject.Call(hdcMem, hPenArrow)
		type POINT struct{ X, Y int32 }
		pts := []POINT{
			{1, 1}, {1, 21}, {6, 16}, {10, 24}, {13, 22}, {9, 15}, {16, 15},
		}
		procPolygon.Call(hdcMem, uintptr(unsafe.Pointer(&pts[0])), uintptr(len(pts)))
		procSelectObject.Call(hdcMem, oldBrush)
		procSelectObject.Call(hdcMem, oldPen)
		procDeleteObject.Call(hBrushArrow)
		procDeleteObject.Call(hPenArrow)
	}

	procSelectObject.Call(hdcMem, oldFont)
	procDeleteObject.Call(hFont)
	procDeleteObject.Call(hBrushBadge)
	procDeleteObject.Call(hPenBadge)

	procSelectObject.Call(hdcMem, hOldBmp)
	procDeleteDC.Call(hdcMem)
	return hBitmap
}

var globalSecondCursor *SecondCursor

// initSecondCursor cria a janela flutuante ultra-leve do cursor do operador em thread Win32 dedicada.
func initSecondCursor(operatorName string) *SecondCursor {
	if operatorName == "" {
		operatorName = "Operador"
	}

	sc := &SecondCursor{
		operatorName: operatorName,
		lastMove:     time.Now(),
	}
	ready := make(chan struct{})

	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()

		nameRunes := len([]rune(truncateRunes(operatorName, 26)))
		w := 96 + nameRunes*8
		if w < 190 {
			w = 190
		}
		if w > 310 {
			w = 310
		}
		h := 40

		hdcScreen, _, _ := procGetDC.Call(0)
		hBitmap := renderCursorBitmap(hdcScreen, w, h, operatorName, false)
		hBmpLaser := renderCursorBitmap(hdcScreen, w, h, operatorName, true)
		procReleaseDC.Call(0, hdcScreen)

		className, _ := syscall.UTF16PtrFromString("STATIC")
		windowName, _ := syscall.UTF16PtrFromString("SpektrRemoteCursor")
		hwnd, _, _ := procCreateWindowExW.Call(
			WS_EX_LAYERED|WS_EX_TRANSPARENT|WS_EX_TOPMOST|WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE,
			uintptr(unsafe.Pointer(className)),
			uintptr(unsafe.Pointer(windowName)),
			WS_POPUP|WS_VISIBLE|SS_BITMAP,
			uintptr(0x7FFF), uintptr(0x7FFF),
			uintptr(w), uintptr(h),
			0, 0, 0, 0,
		)

		if hwnd != 0 {
			procSetLayeredWindowAttributes.Call(hwnd, uintptr(COLOR_MAGENTA), 255, LWA_COLORKEY)
			// Exclui o cursor/identificação da captura RDP: só a pessoa conectada vê a identificação do técnico.
			procSetWindowDisplayAffinity.Call(hwnd, uintptr(WDA_EXCLUDEFROMCAPTURE))
			procSendMessageW.Call(hwnd, STM_SETIMAGE, IMAGE_BITMAP, hBitmap)
		}

		sc.hwnd = hwnd
		sc.hBitmap = hBitmap
		sc.hBmpLaser = hBmpLaser
		globalSecondCursor = sc
		close(ready)

		if hwnd == 0 {
			return
		}

		var msg winMSG
		for {
			r, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
			if int32(r) <= 0 {
				break
			}
			switch msg.Message {
			case wmAppCursorMove:
				x := atomic.LoadInt64(&sc.targetX)
				y := atomic.LoadInt64(&sc.targetY)
				if atomic.LoadInt32(&sc.laserMode) != 0 {
					x -= 15
					y -= 15
				}
				procSetWindowPos.Call(
					hwnd,
					^uintptr(0), // HWND_TOPMOST
					uintptr(int32(x)), uintptr(int32(y)),
					0, 0,
					SWP_NOSIZE|SWP_NOACTIVATE|SWP_SHOWWINDOW,
				)
			case wmAppCursorMode:
				if msg.WParam != 0 && hBmpLaser != 0 {
					procSendMessageW.Call(hwnd, STM_SETIMAGE, IMAGE_BITMAP, hBmpLaser)
				} else if hBitmap != 0 {
					procSendMessageW.Call(hwnd, STM_SETIMAGE, IMAGE_BITMAP, hBitmap)
				}
			case wmAppCursorQuit:
				procDestroyWindow.Call(hwnd)
				sc.hwnd = 0
				if hBitmap != 0 {
					procDeleteObject.Call(hBitmap)
				}
				if hBmpLaser != 0 {
					procDeleteObject.Call(hBmpLaser)
				}
				return
			default:
				procTranslateMessage.Call(uintptr(unsafe.Pointer(&msg)))
				procDispatchMessageW.Call(uintptr(unsafe.Pointer(&msg)))
			}
		}
	}()

	select {
	case <-ready:
	case <-time.After(1 * time.Second):
	}
	return sc
}

// Move posiciona o cursor do operador de forma 100% assíncrona via PostMessageW (zero deadlock cross-thread).
func (sc *SecondCursor) Move(x, y int) {
	if sc == nil || atomic.LoadInt32(&sc.closed) != 0 {
		return
	}
	hwnd := sc.hwnd
	if hwnd == 0 {
		return
	}
	sc.lastMove = time.Now()
	atomic.StoreInt64(&sc.targetX, int64(x))
	atomic.StoreInt64(&sc.targetY, int64(y))
	procPostMessageCursor.Call(hwnd, wmAppCursorMove, 0, 0)
}

// SetLaser alterna o ponteiro remoto entre Modo Normal (seta + nome) e Modo Laser Pointer (anel vermelho + nome).
func (sc *SecondCursor) SetLaser(enabled bool) {
	if sc == nil || atomic.LoadInt32(&sc.closed) != 0 {
		return
	}
	var want int32
	var wp uintptr
	if enabled {
		want = 1
		wp = 1
	}
	if atomic.SwapInt32(&sc.laserMode, want) == want {
		return
	}
	if sc.hwnd != 0 {
		procPostMessageCursor.Call(sc.hwnd, wmAppCursorMode, wp, 0)
	}
}

// Destroy solicita o encerramento limpo da janela na thread dona.
func (sc *SecondCursor) Destroy() {
	if sc == nil || !atomic.CompareAndSwapInt32(&sc.closed, 0, 1) {
		return
	}
	hwnd := sc.hwnd
	if hwnd != 0 {
		procPostMessageCursor.Call(hwnd, wmAppCursorQuit, 0, 0)
	}
	if globalSecondCursor == sc {
		globalSecondCursor = nil
	}
}
