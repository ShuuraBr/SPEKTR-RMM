package main

import (
	"bytes"
	"fmt"
	"image"
	"image/jpeg"
	"runtime"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

const (
	rdpTileCols = 8
	rdpTileRows = 6
	rdpTileMax  = rdpTileCols * rdpTileRows
)

var (
	gdiMu             sync.Mutex
	lastGdiHash       uint64
	lastGdiJpeg       []byte
	lastGdiTime       time.Time
	lastTileHashes    [rdpTileMax]uint64
	lastTileValid     bool
	gdiResMu          sync.Mutex
	cachedDstW        int
	cachedDstH        int
	cachedMonitorIdx  int = -999
	cachedHdcSrc      uintptr
	cachedHdcIsCreate bool
	cachedHdcMem      uintptr
	cachedHBmp        uintptr
	cachedOldBmp      uintptr
	cachedImg         *image.RGBA
	cachedMons        []RDPMonitorInfo
	cachedMonsAt      time.Time
)

func fastPixelHash(pix []byte) uint64 {
	var h uint64 = 14695981039346656037
	step := 64
	if len(pix) < step {
		step = 4
	}
	for i := 0; i < len(pix)-1; i += step {
		h = (h ^ uint64(pix[i])) * 1099511628211
		h = (h ^ (uint64(pix[i+1]) << 8)) * 1099511628211
	}
	return h
}

func tilePixelHash(img *image.RGBA, x0, y0, tw, th int) uint64 {
	var h uint64 = 14695981039346656037
	pix := img.Pix
	stride := img.Stride
	// Amostra densa (a cada 2 linhas e 2 pixels) detecta até cursor de texto piscando!
	for y := y0; y < y0+th; y += 2 {
		row := y * stride
		end := row + (x0+tw)*4
		for off := row + x0*4; off+3 < end; off += 8 {
			v := uint32(pix[off]) | uint32(pix[off+1])<<8 | uint32(pix[off+2])<<16
			h = (h ^ uint64(v)) * 1099511628211
		}
	}
	return h
}

func swapBGRAInRect(img *image.RGBA, x0, y0, tw, th int) {
	pix := img.Pix
	stride := img.Stride
	for y := y0; y < y0+th; y++ {
		off := y*stride + x0*4
		end := off + tw*4
		for off+7 < end {
			u := (*uint64)(unsafe.Pointer(&pix[off]))
			v := *u
			*u = (v & 0xFF00FF00FF00FF00) | ((v & 0x000000FF000000FF) << 16) | ((v & 0x00FF000000FF0000) >> 16)
			off += 8
		}
		for off+3 < end {
			pix[off], pix[off+2] = pix[off+2], pix[off]
			off += 4
		}
	}
}

// captureDeltaGDI captura a tela usando HALFTONE (sem pixelação), CreateDC("DISPLAY")
// (suporte multi-monitor completo inclusive X negativo) e Tile Delta 8x6 estilo DeskRT.
func captureDeltaGDI(monitorIdx int, scalePercent int, quality int, forceKeyframe bool) (capturedFrame, bool, error) {
	if quality <= 0 {
		quality = 82
	}
	if quality > 92 {
		quality = 92
	}
	if quality < 45 {
		quality = 45
	}
	if scalePercent < 50 || scalePercent > 100 {
		scalePercent = 100
	}

	vx, _, _ := procGetSystemMetrics.Call(uintptr(SM_XVIRTUALSCREEN))
	vy, _, _ := procGetSystemMetrics.Call(uintptr(SM_YVIRTUALSCREEN))
	vw, _, _ := procGetSystemMetrics.Call(uintptr(SM_CXVIRTUALSCREEN))
	vh, _, _ := procGetSystemMetrics.Call(uintptr(SM_CYVIRTUALSCREEN))
	x, y, w, h := int(int32(vx)), int(int32(vy)), int(vw), int(vh)
	if monitorIdx >= 0 {
		gdiResMu.Lock()
		needEnum := len(cachedMons) == 0 || time.Since(cachedMonsAt) > 5*time.Second || cachedMonitorIdx != monitorIdx
		monitors := cachedMons
		gdiResMu.Unlock()
		if needEnum {
			fresh := enumRDPMonitors()
			if len(fresh) == 0 {
				fresh = safeEnumMonitors()
			}
			gdiResMu.Lock()
			cachedMons = fresh
			cachedMonsAt = time.Now()
			monitors = fresh
			gdiResMu.Unlock()
		}
		if monitorIdx < len(monitors) {
			m := monitors[monitorIdx]
			x, y, w, h = m.X, m.Y, m.Width, m.Height
		}
	}
	dstW, dstH := w*scalePercent/100, h*scalePercent/100
	if dstW < 1 {
		dstW = 1
	}
	if dstH < 1 {
		dstH = 1
	}

	gdiResMu.Lock()
	defer gdiResMu.Unlock()

	// 1. CreateDCW("DISPLAY") abrange 100% do desktop virtual multi-monitor (inclusive coordenadas negativas)
	if cachedHdcSrc == 0 {
		dispPtr, _ := syscall.UTF16PtrFromString("DISPLAY")
		if dc, _, _ := procCreateDC.Call(uintptr(unsafe.Pointer(dispPtr)), 0, 0, 0); dc != 0 {
			cachedHdcSrc = dc
			cachedHdcIsCreate = true
		} else {
			cachedHdcSrc, _, _ = procGetDC.Call(0)
			cachedHdcIsCreate = false
		}
	}
	if cachedHdcSrc == 0 {
		return capturedFrame{}, false, fmt.Errorf("CreateDC/GetDC failed")
	}

	// 2. Se monitor ou resolução mudou, força Keyframe limpo
	if cachedMonitorIdx != monitorIdx {
		cachedMonitorIdx = monitorIdx
		cachedDstW = 0
		cachedDstH = 0
		lastTileValid = false
		forceKeyframe = true
	}

	if cachedDstW != dstW || cachedDstH != dstH || cachedHdcMem == 0 || cachedHBmp == 0 {
		if cachedHdcMem != 0 && cachedHBmp != 0 {
			procSelectObject.Call(cachedHdcMem, cachedOldBmp)
			procDeleteObject.Call(cachedHBmp)
			procDeleteDC.Call(cachedHdcMem)
			cachedHdcMem = 0
			cachedHBmp = 0
		}
		cachedHdcMem, _, _ = procCreateCompatibleDC.Call(cachedHdcSrc)
		cachedHBmp, _, _ = procCreateCompatibleBitmap.Call(cachedHdcSrc, uintptr(dstW), uintptr(dstH))
		if cachedHdcMem == 0 || cachedHBmp == 0 {
			return capturedFrame{}, false, fmt.Errorf("CreateCompatibleDC/Bitmap failed")
		}
		cachedOldBmp, _, _ = procSelectObject.Call(cachedHdcMem, cachedHBmp)
		// HALFTONE: filtragem bilinear/bicúbica nativa do Windows (elimina serrilhado em textos!)
		if procSetStretchBltMode.Find() == nil {
			procSetStretchBltMode.Call(cachedHdcMem, uintptr(HALFTONE))
		}
		if procSetBrushOrgEx.Find() == nil {
			procSetBrushOrgEx.Call(cachedHdcMem, 0, 0, 0)
		}
		cachedDstW = dstW
		cachedDstH = dstH
		cachedImg = image.NewRGBA(image.Rect(0, 0, dstW, dstH))
		lastTileValid = false
		forceKeyframe = true
	}

	// 3. Captura GDI (BitBlt 1:1 quando 100%, StretchBlt HALFTONE quando escalonado)
	// uintptr(int32(x)) preserva coordenadas negativas de monitores à esquerda/acima corretamente
	if w == dstW && h == dstH && procBitBlt.Find() == nil {
		procBitBlt.Call(cachedHdcMem, 0, 0, uintptr(dstW), uintptr(dstH), cachedHdcSrc, uintptr(int32(x)), uintptr(int32(y)), SRCCOPY)
	} else {
		procStretchBlt.Call(cachedHdcMem, 0, 0, uintptr(dstW), uintptr(dstH), cachedHdcSrc, uintptr(int32(x)), uintptr(int32(y)), uintptr(w), uintptr(h), SRCCOPY)
	}

	bi := BITMAPINFO{}
	bi.BmiHeader.BiSize = int32(unsafe.Sizeof(bi.BmiHeader))
	bi.BmiHeader.BiWidth = int32(dstW)
	bi.BmiHeader.BiHeight = -int32(dstH)
	bi.BmiHeader.BiPlanes = 1
	bi.BmiHeader.BiBitCount = 32
	procGetDIBits.Call(cachedHdcMem, cachedHBmp, 0, uintptr(dstH), uintptr(unsafe.Pointer(&cachedImg.Pix[0])), uintptr(unsafe.Pointer(&bi)), DIB_RGB_COLORS)

	// 4. Dirty-Rect Tile Diffing (grade 8x6 = 48 tiles)
	type dirtyRect struct{ idx, x, y, w, h int; hash uint64 }
	var dirty []dirtyRect
	for row := 0; row < rdpTileRows; row++ {
		y0 := row * dstH / rdpTileRows
		y1 := (row + 1) * dstH / rdpTileRows
		th := y1 - y0
		if th <= 0 {
			continue
		}
		for col := 0; col < rdpTileCols; col++ {
			x0 := col * dstW / rdpTileCols
			x1 := (col + 1) * dstW / rdpTileCols
			tw := x1 - x0
			if tw <= 0 {
				continue
			}
			idx := row*rdpTileCols + col
			hTile := tilePixelHash(cachedImg, x0, y0, tw, th)
			if forceKeyframe || !lastTileValid || hTile != lastTileHashes[idx] {
				dirty = append(dirty, dirtyRect{idx: idx, x: x0, y: y0, w: tw, h: th, hash: hTile})
			}
		}
	}

	// Tela 100% parada -> ZERO bytes na rede!
	if !forceKeyframe && lastTileValid && len(dirty) == 0 {
		return capturedFrame{}, true, nil
	}

	// Se > 60% dos tiles mudaram ou é keyframe, envia 1 Full Keyframe JPEG
	if forceKeyframe || !lastTileValid || len(dirty) > (rdpTileMax*60)/100 {
		swapBGRAInRect(cachedImg, 0, 0, dstW, dstH)
		var buf bytes.Buffer
		if err := jpeg.Encode(&buf, cachedImg, &jpeg.Options{Quality: quality}); err != nil {
			return capturedFrame{}, false, err
		}
		for _, d := range dirty {
			lastTileHashes[d.idx] = d.hash
		}
		lastTileValid = true
		out := make([]byte, buf.Len())
		copy(out, buf.Bytes())
		return capturedFrame{data: out, w: dstW, h: dstH, isDelta: false}, false, nil
	}

	// Caso normal (1 a 28 tiles alterados): codifica APENAS os blocos alterados (zero-copy SubImage!)
	tiles := make([]RDPTile, 0, len(dirty))
	var tBuf bytes.Buffer
	for _, d := range dirty {
		swapBGRAInRect(cachedImg, d.x, d.y, d.w, d.h)
		tBuf.Reset()
		sub := cachedImg.SubImage(image.Rect(d.x, d.y, d.x+d.w, d.y+d.h))
		if err := jpeg.Encode(&tBuf, sub, &jpeg.Options{Quality: quality}); err != nil {
			continue
		}
		rawTile := make([]byte, tBuf.Len())
		copy(rawTile, tBuf.Bytes())
		tiles = append(tiles, RDPTile{
			X: d.x, Y: d.y, W: d.w, H: d.h,
			Raw: rawTile,
		})
		lastTileHashes[d.idx] = d.hash
	}
	if len(tiles) == 0 {
		return capturedFrame{}, true, nil
	}
	return capturedFrame{tiles: tiles, isDelta: true, w: dstW, h: dstH}, false, nil
}

// captureScreenGDI mantido para compatibilidade com chamadas legadas de frame único
func captureScreenGDI(monitorIdx int, scalePercent int, quality int) ([]byte, int, int, error) {
	cf, _, err := captureDeltaGDI(monitorIdx, scalePercent, quality, true)
	if err != nil {
		return nil, 0, 0, err
	}
	return cf.data, cf.w, cf.h, nil
}

func captureScreenOnDesktop(hDesk uintptr, monitorIdx int, scalePercent int, quality int) ([]byte, int, int, error) {
	// Called from silent-mode RDP: desktop is already set up by handleRemoteDesktop.
	// We set the thread desktop here without the OpenInputDesktop override.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	tidRet, _, _ := procGetCurrentThreadId.Call()
	hOld, _, _ := procGetThreadDesktop.Call(tidRet)
	procSetThreadDesktop.Call(hDesk)
	defer func() { procSetThreadDesktop.Call(hOld) }()
	return captureScreenGDI(monitorIdx, scalePercent, quality)
}

