package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"image"
	"image/jpeg"
	"log"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

// Pure-Go DXGI 1.2 Desktop Duplication API (zero CGO).
// Captura diretamente da VRAM da GPU com dirty-rects nativos do Windows (até 60 FPS, <3% CPU).
// Faz fallback automático e transparente para GDI em Session 0, UAC, tela bloqueada ou VMs sem D3D11.

var (
	modD3D11               = syscall.NewLazyDLL("d3d11.dll")
	procD3D11CreateDevice = modD3D11.NewProc("D3D11CreateDevice")
)

const (
	d3dDriverTypeHardware    = 1
	d3d11CreateDeviceBGRA    = 0x20
	d3d11SDKVersion          = 7
	d3d11UsageStaging        = 3
	d3d11CPUAccessRead       = 0x20000
	d3d11MapRead             = 1

	dxgiErrorWaitTimeout = 0x887A0027
	dxgiErrorAccessLost  = 0x887A0026
	dxgiErrorNotFound    = 0x887A0002
)

type comGUID struct {
	Data1 uint32
	Data2 uint16
	Data3 uint16
	Data4 [8]byte
}

var (
	iidIDXGIDevice    = comGUID{0x54ec77fa, 0x1377, 0x44e6, [8]byte{0x8c, 0x32, 0x88, 0xfd, 0x5f, 0x44, 0xc8, 0x4c}}
	iidIDXGIOutput1   = comGUID{0x00cddea8, 0x939b, 0x4b83, [8]byte{0xa3, 0x40, 0xa6, 0x85, 0x22, 0x66, 0x66, 0xcc}}
	iidID3D11Texture2 = comGUID{0x6f15aaf2, 0xd208, 0x4e89, [8]byte{0x9a, 0xb4, 0x48, 0x95, 0x35, 0xd3, 0x4f, 0x9c}}
)

type dxgiRect struct {
	Left   int32
	Top    int32
	Right  int32
	Bottom int32
}

type dxgiOutputDesc struct {
	DeviceName        [32]uint16
	DesktopCoords     dxgiRect
	AttachedToDesktop int32
	Rotation          uint32
	Monitor           uintptr
}

type dxgiOutduplPointerPosition struct {
	X       int32
	Y       int32
	Visible int32
}

type dxgiOutduplFrameInfo struct {
	LastPresentTime           int64
	LastMouseUpdateTime       int64
	AccumulatedFrames         uint32
	RectsCoalesced            int32
	ProtectedContentMaskedOut int32
	PointerPosition           dxgiOutduplPointerPosition
	TotalMetadataBufferSize   uint32
	PointerShapeBufferSize    uint32
}

type d3d11SampleDesc struct {
	Count   uint32
	Quality uint32
}

type d3d11Texture2DDesc struct {
	Width          uint32
	Height         uint32
	MipLevels      uint32
	ArraySize      uint32
	Format         uint32
	SampleDesc     d3d11SampleDesc
	Usage          uint32
	BindFlags      uint32
	CPUAccessFlags uint32
	MiscFlags      uint32
}

type d3d11MappedSubresource struct {
	PData      uintptr
	RowPitch   uint32
	DepthPitch uint32
}

// comCall invoca método COM no índice de vtable informado.
func comCall(obj uintptr, vtableIdx uintptr, args ...uintptr) uintptr {
	vtbl := *(*uintptr)(unsafe.Pointer(obj))
	fn := *(*uintptr)(unsafe.Pointer(vtbl + vtableIdx*unsafe.Sizeof(uintptr(0))))
	all := make([]uintptr, 0, len(args)+1)
	all = append(all, obj)
	all = append(all, args...)
	r, _, _ := syscall.SyscallN(fn, all...)
	return r
}

func comRelease(obj *uintptr) {
	if obj != nil && *obj != 0 {
		comCall(*obj, 2) // IUnknown::Release
		*obj = 0
	}
}

type dxgiCapturer struct {
	mu          sync.Mutex
	device      uintptr
	ctx         uintptr
	dupl        uintptr
	staging     uintptr
	monitorIdx  int
	srcW        int
	srcH        int
	dstW        int
	dstH        int
	rgba        *image.RGBA
	dirtyBuf    []dxgiRect
	tileHashes  [rdpTileMax]uint64
	tilesValid  bool
	active      bool
	failCount   int
}

var globalDXGI = &dxgiCapturer{monitorIdx: -1}

func (d *dxgiCapturer) releaseLocked() {
	comRelease(&d.staging)
	comRelease(&d.dupl)
	comRelease(&d.ctx)
	comRelease(&d.device)
	d.srcW, d.srcH = 0, 0
	d.dstW, d.dstH = 0, 0
	d.tilesValid = false
	d.active = false
}

// initLocked cria dispositivo D3D11 + IDXGIOutputDuplication correspondendo exatamente ao monitorIdx.
func (d *dxgiCapturer) initLocked(monitorIdx int) error {
	d.releaseLocked()

	if procD3D11CreateDevice.Find() != nil {
		return fmt.Errorf("d3d11.dll indisponível")
	}

	var device, ctx, featureLevel uintptr
	hr, _, _ := procD3D11CreateDevice.Call(
		0, // default adapter
		d3dDriverTypeHardware,
		0,
		d3d11CreateDeviceBGRA,
		0, 0,
		d3d11SDKVersion,
		uintptr(unsafe.Pointer(&device)),
		uintptr(unsafe.Pointer(&featureLevel)),
		uintptr(unsafe.Pointer(&ctx)),
	)
	if int32(hr) < 0 || device == 0 || ctx == 0 {
		comRelease(&device)
		comRelease(&ctx)
		return fmt.Errorf("D3D11CreateDevice hr=0x%X", uint32(hr))
	}

	var dxgiDev uintptr
	hr = comCall(device, 0, uintptr(unsafe.Pointer(&iidIDXGIDevice)), uintptr(unsafe.Pointer(&dxgiDev)))
	if int32(hr) < 0 || dxgiDev == 0 {
		comRelease(&ctx)
		comRelease(&device)
		return fmt.Errorf("QueryInterface(IDXGIDevice) hr=0x%X", uint32(hr))
	}
	defer comRelease(&dxgiDev)

	var adapter uintptr
	hr = comCall(dxgiDev, 7, uintptr(unsafe.Pointer(&adapter))) // IDXGIDevice::GetAdapter
	if int32(hr) < 0 || adapter == 0 {
		comRelease(&ctx)
		comRelease(&device)
		return fmt.Errorf("GetAdapter hr=0x%X", uint32(hr))
	}
	defer comRelease(&adapter)

	// Resolver retângulo alvo via enumRDPMonitors() para manter índice 100% consistente com GDI/input
	targetRect := dxgiRect{}
	hasTargetRect := false
	mons := enumRDPMonitors()
	if monitorIdx >= 0 && monitorIdx < len(mons) {
		m := mons[monitorIdx]
		targetRect = dxgiRect{
			Left:   int32(m.X),
			Top:    int32(m.Y),
			Right:  int32(m.X + m.Width),
			Bottom: int32(m.Y + m.Height),
		}
		hasTargetRect = true
	}

	var chosenOutput uintptr
	var fallbackOutput uintptr
	for i := uintptr(0); i < 16; i++ {
		var out uintptr
		hr = comCall(adapter, 7, i, uintptr(unsafe.Pointer(&out))) // IDXGIAdapter::EnumOutputs
		if uint32(hr) == dxgiErrorNotFound || int32(hr) < 0 || out == 0 {
			break
		}
		var desc dxgiOutputDesc
		comCall(out, 7, uintptr(unsafe.Pointer(&desc))) // IDXGIOutput::GetDesc
		if hasTargetRect &&
			desc.DesktopCoords.Left == targetRect.Left &&
			desc.DesktopCoords.Top == targetRect.Top &&
			desc.DesktopCoords.Right == targetRect.Right &&
			desc.DesktopCoords.Bottom == targetRect.Bottom {
			chosenOutput = out
			break
		}
		if int(i) == monitorIdx && fallbackOutput == 0 {
			fallbackOutput = out
			continue
		}
		comRelease(&out)
	}
	if chosenOutput == 0 {
		chosenOutput = fallbackOutput
	} else if fallbackOutput != 0 {
		comRelease(&fallbackOutput)
	}
	if chosenOutput == 0 {
		comRelease(&ctx)
		comRelease(&device)
		return fmt.Errorf("monitorIdx=%d não encontrado no IDXGIAdapter", monitorIdx)
	}
	defer comRelease(&chosenOutput)

	var out1 uintptr
	hr = comCall(chosenOutput, 0, uintptr(unsafe.Pointer(&iidIDXGIOutput1)), uintptr(unsafe.Pointer(&out1)))
	if int32(hr) < 0 || out1 == 0 {
		comRelease(&ctx)
		comRelease(&device)
		return fmt.Errorf("QueryInterface(IDXGIOutput1) hr=0x%X", uint32(hr))
	}
	defer comRelease(&out1)

	var dupl uintptr
	hr = comCall(out1, 22, device, uintptr(unsafe.Pointer(&dupl))) // IDXGIOutput1::DuplicateOutput
	if int32(hr) < 0 || dupl == 0 {
		comRelease(&ctx)
		comRelease(&device)
		return fmt.Errorf("DuplicateOutput hr=0x%X", uint32(hr))
	}

	d.device = device
	d.ctx = ctx
	d.dupl = dupl
	d.monitorIdx = monitorIdx
	d.active = true
	d.failCount = 0
	d.tilesValid = false
	log.Printf("[DXGI] GPU Desktop Duplication ativo para monitor=%d", monitorIdx)
	return nil
}

// copyBGRAToRGBARect converte apenas a região retangular [rx0,ry0)-(rx1,ry1) (em coords dst) de BGRA para RGBA.
// Quando apenas um dirty rect pequeno muda (ex: cursor piscando ou digitação), reduz trabalho de CPU em até 500x.
func copyBGRAToRGBARect(src []byte, rowPitch, srcW, srcH int, dst *image.RGBA, rx0, ry0, rx1, ry1 int) {
	dstW := dst.Bounds().Dx()
	dstH := dst.Bounds().Dy()
	if rx0 < 0 {
		rx0 = 0
	}
	if ry0 < 0 {
		ry0 = 0
	}
	if rx1 > dstW {
		rx1 = dstW
	}
	if ry1 > dstH {
		ry1 = dstH
	}
	if rx0 >= rx1 || ry0 >= ry1 {
		return
	}
	dpix := dst.Pix
	dstride := dst.Stride

	if srcW == dstW && srcH == dstH {
		for y := ry0; y < ry1; y++ {
			srow := y * rowPitch
			drow := y * dstride
			for x := rx0; x < rx1; x++ {
				si := srow + x*4
				di := drow + x*4
				dpix[di] = src[si+2]   // R
				dpix[di+1] = src[si+1] // G
				dpix[di+2] = src[si]   // B
				dpix[di+3] = 255       // A
			}
		}
		return
	}

	// Downscale bilinear 2x2 fixo (16.16 fixed-point) apenas dentro do retângulo alterado
	xRatio := ((srcW - 1) << 16) / maxInt(dstW-1, 1)
	yRatio := ((srcH - 1) << 16) / maxInt(dstH-1, 1)
	for dy := ry0; dy < ry1; dy++ {
		syFP := dy * yRatio
		sy0 := syFP >> 16
		sy1 := sy0 + 1
		if sy1 >= srcH {
			sy1 = srcH - 1
		}
		wy := syFP & 0xFFFF
		iwy := 65536 - wy

		srow0 := sy0 * rowPitch
		srow1 := sy1 * rowPitch
		drow := dy * dstride

		for dx := rx0; dx < rx1; dx++ {
			sxFP := dx * xRatio
			sx0 := sxFP >> 16
			sx1 := sx0 + 1
			if sx1 >= srcW {
				sx1 = srcW - 1
			}
			wx := sxFP & 0xFFFF
			iwx := 65536 - wx

			w00 := (iwx * iwy) >> 16
			w10 := (wx * iwy) >> 16
			w01 := (iwx * wy) >> 16
			w11 := (wx * wy) >> 16

			p00 := srow0 + sx0*4
			p10 := srow0 + sx1*4
			p01 := srow1 + sx0*4
			p11 := srow1 + sx1*4

			di := drow + dx*4
			dpix[di] = byte((int(src[p00+2])*w00 + int(src[p10+2])*w10 + int(src[p01+2])*w01 + int(src[p11+2])*w11) >> 16)
			dpix[di+1] = byte((int(src[p00+1])*w00 + int(src[p10+1])*w10 + int(src[p01+1])*w01 + int(src[p11+1])*w11) >> 16)
			dpix[di+2] = byte((int(src[p00])*w00 + int(src[p10])*w10 + int(src[p01])*w01 + int(src[p11])*w11) >> 16)
			dpix[di+3] = 255
		}
	}
}

// copyBGRAToRGBA converte o frame completo BGRA para RGBA.
func copyBGRAToRGBA(src []byte, rowPitch, srcW, srcH int, dst *image.RGBA) {
	copyBGRAToRGBARect(src, rowPitch, srcW, srcH, dst, 0, 0, dst.Bounds().Dx(), dst.Bounds().Dy())
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

// captureDeltaDXGI tenta capturar via GPU DXGI Desktop Duplication.
// Retorna (frame, unchanged, engine="dxgi", err). Em erro, o caller faz fallback transparente para GDI.
func captureDeltaDXGI(monitorIdx, scalePercent, quality int, forceKeyframe bool, timeoutMs uint32) (capturedFrame, bool, error) {
	if scalePercent <= 0 || scalePercent > 100 {
		scalePercent = 100
	}
	if quality < 45 {
		quality = 45
	}
	if quality > 92 {
		quality = 92
	}

	d := globalDXGI
	d.mu.Lock()
	defer d.mu.Unlock()

	if !d.active || d.monitorIdx != monitorIdx {
		if err := d.initLocked(monitorIdx); err != nil {
			d.failCount++
			return capturedFrame{}, false, err
		}
		forceKeyframe = true
	}

	var frameInfo dxgiOutduplFrameInfo
	var desktopRes uintptr
	hr := comCall(
		d.dupl, 8, // AcquireNextFrame
		uintptr(timeoutMs),
		uintptr(unsafe.Pointer(&frameInfo)),
		uintptr(unsafe.Pointer(&desktopRes)),
	)
	if uint32(hr) == dxgiErrorWaitTimeout {
		if !forceKeyframe && d.tilesValid {
			return capturedFrame{engine: "dxgi"}, true, nil
		}
		// Se um keyframe foi forçado mas a tela não mudou, reenvia o RGBA em cache!
		if d.rgba != nil && d.dstW > 0 && d.dstH > 0 {
			var buf bytes.Buffer
			if err := jpeg.Encode(&buf, d.rgba, &jpeg.Options{Quality: quality}); err == nil {
				out := make([]byte, buf.Len())
				copy(out, buf.Bytes())
				return capturedFrame{data: out, w: d.dstW, h: d.dstH, isDelta: false, engine: "dxgi"}, false, nil
			}
		}
		return capturedFrame{engine: "dxgi"}, true, nil
	}
	if uint32(hr) == dxgiErrorAccessLost || int32(hr) < 0 || desktopRes == 0 {
		d.releaseLocked()
		return capturedFrame{}, false, fmt.Errorf("AcquireNextFrame hr=0x%X", uint32(hr))
	}
	defer comCall(d.dupl, 14) // IDXGIOutputDuplication::ReleaseFrame
	defer comRelease(&desktopRes)

	// Se apenas o ponteiro do mouse moveu (sem mudança de pixels na tela) e não há keyframe forçado
	if frameInfo.LastPresentTime == 0 && !forceKeyframe && d.tilesValid {
		return capturedFrame{engine: "dxgi"}, true, nil
	}

	// Query ID3D11Texture2D
	var tex uintptr
	hr = comCall(desktopRes, 0, uintptr(unsafe.Pointer(&iidID3D11Texture2)), uintptr(unsafe.Pointer(&tex)))
	if int32(hr) < 0 || tex == 0 {
		return capturedFrame{}, false, fmt.Errorf("QueryInterface(ID3D11Texture2D) hr=0x%X", uint32(hr))
	}
	defer comRelease(&tex)

	var desc d3d11Texture2DDesc
	comCall(tex, 10, uintptr(unsafe.Pointer(&desc))) // ID3D11Texture2D::GetDesc
	srcW, srcH := int(desc.Width), int(desc.Height)
	if srcW <= 0 || srcH <= 0 {
		return capturedFrame{}, false, fmt.Errorf("textura DXGI vazia")
	}

	dstW := maxInt(srcW*scalePercent/100, 1)
	dstH := maxInt(srcH*scalePercent/100, 1)

	if d.staging == 0 || d.srcW != srcW || d.srcH != srcH {
		comRelease(&d.staging)
		sdesc := desc
		sdesc.MipLevels = 1
		sdesc.ArraySize = 1
		sdesc.Usage = d3d11UsageStaging
		sdesc.BindFlags = 0
		sdesc.CPUAccessFlags = d3d11CPUAccessRead
		sdesc.MiscFlags = 0
		hr = comCall(d.device, 5, uintptr(unsafe.Pointer(&sdesc)), 0, uintptr(unsafe.Pointer(&d.staging)))
		if int32(hr) < 0 || d.staging == 0 {
			d.releaseLocked()
			return capturedFrame{}, false, fmt.Errorf("CreateTexture2D(staging) hr=0x%X", uint32(hr))
		}
		d.srcW, d.srcH = srcW, srcH
		forceKeyframe = true
	}

	if d.rgba == nil || d.dstW != dstW || d.dstH != dstH {
		d.rgba = image.NewRGBA(image.Rect(0, 0, dstW, dstH))
		d.dstW, d.dstH = dstW, dstH
		d.tilesValid = false
		forceKeyframe = true
	}

	// Ler Dirty Rects nativos da GPU (quando disponíveis)
	var dirtyRects []dxgiRect
	if !forceKeyframe && d.tilesValid && frameInfo.TotalMetadataBufferSize > 0 {
		maxRects := int(frameInfo.TotalMetadataBufferSize) / int(unsafe.Sizeof(dxgiRect{}))
		if maxRects > 0 && maxRects < 4096 {
			if cap(d.dirtyBuf) < maxRects {
				d.dirtyBuf = make([]dxgiRect, maxRects)
			}
			d.dirtyBuf = d.dirtyBuf[:maxRects]
			var reqBytes uint32
			hrDirty := comCall(
				d.dupl, 9, // GetFrameDirtyRects
				uintptr(maxRects*int(unsafe.Sizeof(dxgiRect{}))),
				uintptr(unsafe.Pointer(&d.dirtyBuf[0])),
				uintptr(unsafe.Pointer(&reqBytes)),
			)
			if int32(hrDirty) >= 0 && reqBytes > 0 {
				cnt := int(reqBytes) / int(unsafe.Sizeof(dxgiRect{}))
				if cnt > 0 && cnt <= len(d.dirtyBuf) {
					dirtyRects = d.dirtyBuf[:cnt]
				}
			}
		}
	}

	// Copiar VRAM -> Staging e mapear para leitura CPU
	comCall(d.ctx, 47, d.staging, tex) // ID3D11DeviceContext::CopyResource
	var mapped d3d11MappedSubresource
	hr = comCall(d.ctx, 14, d.staging, 0, d3d11MapRead, 0, uintptr(unsafe.Pointer(&mapped))) // Map
	if int32(hr) < 0 || mapped.PData == 0 {
		return capturedFrame{}, false, fmt.Errorf("Map staging hr=0x%X", uint32(hr))
	}
	totalBytes := int(mapped.RowPitch) * srcH
	srcSlice := unsafe.Slice((*byte)(unsafe.Pointer(mapped.PData)), totalBytes)
	if !forceKeyframe && d.tilesValid && len(dirtyRects) > 0 && len(dirtyRects) <= 32 {
		// Converte APENAS os dirty rects reportados pela GPU (evita copiar 8.3 MB por frame!)
		for _, r := range dirtyRects {
			rx0 := int(r.Left) * dstW / srcW
			ry0 := int(r.Top) * dstH / srcH
			rx1 := (int(r.Right)*dstW+srcW-1)/srcW + 1
			ry1 := (int(r.Bottom)*dstH+srcH-1)/srcH + 1
			copyBGRAToRGBARect(srcSlice, int(mapped.RowPitch), srcW, srcH, d.rgba, rx0, ry0, rx1, ry1)
		}
	} else {
		copyBGRAToRGBA(srcSlice, int(mapped.RowPitch), srcW, srcH, d.rgba)
	}
	comCall(d.ctx, 15, d.staging, 0) // Unmap

	// Mapear dirty rects da GPU para a grade 8x6 (ou hash fallback quando driver não informa dirty rects)
	type dirtyTile struct {
		idx, x, y, w, h int
		hash            uint64
	}
	var dirty []dirtyTile

	tileHitByGPU := func(tx0, ty0, tw, th int) bool {
		if len(dirtyRects) == 0 {
			return true
		}
		// Converter coordenadas dst -> src
		sx0 := int32(tx0 * srcW / dstW)
		sy0 := int32(ty0 * srcH / dstH)
		sx1 := int32((tx0+tw)*srcW/dstW) + 1
		sy1 := int32((ty0+th)*srcH/dstH) + 1
		for _, r := range dirtyRects {
			if r.Right > sx0 && r.Left < sx1 && r.Bottom > sy0 && r.Top < sy1 {
				return true
			}
		}
		return false
	}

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
			if !forceKeyframe && d.tilesValid && !tileHitByGPU(x0, y0, tw, th) {
				continue
			}
			hTile := tilePixelHash(d.rgba, x0, y0, tw, th)
			if forceKeyframe || !d.tilesValid || hTile != d.tileHashes[idx] {
				dirty = append(dirty, dirtyTile{idx: idx, x: x0, y: y0, w: tw, h: th, hash: hTile})
			}
		}
	}

	if !forceKeyframe && d.tilesValid && len(dirty) == 0 {
		return capturedFrame{engine: "dxgi"}, true, nil
	}

	// Keyframe quando forçado ou >60% da tela mudou
	if forceKeyframe || !d.tilesValid || len(dirty) > (rdpTileMax*60)/100 {
		var buf bytes.Buffer
		if err := jpeg.Encode(&buf, d.rgba, &jpeg.Options{Quality: quality}); err != nil {
			return capturedFrame{}, false, err
		}
		for _, dt := range dirty {
			d.tileHashes[dt.idx] = dt.hash
		}
		d.tilesValid = true
		out := make([]byte, buf.Len())
		copy(out, buf.Bytes())
		return capturedFrame{data: out, w: dstW, h: dstH, isDelta: false, engine: "dxgi"}, false, nil
	}

	// Delta tiles: codifica APENAS os blocos modificados (em paralelo quando >= 4 tiles)
	tiles := make([]RDPTile, len(dirty))
	encodeOne := func(i int) {
		dt := dirty[i]
		var tbuf bytes.Buffer
		sub := d.rgba.SubImage(image.Rect(dt.x, dt.y, dt.x+dt.w, dt.y+dt.h))
		if err := jpeg.Encode(&tbuf, sub, &jpeg.Options{Quality: quality}); err != nil {
			return
		}
		raw := make([]byte, tbuf.Len())
		copy(raw, tbuf.Bytes())
		tiles[i] = RDPTile{X: dt.x, Y: dt.y, W: dt.w, H: dt.h, Raw: raw}
		d.tileHashes[dt.idx] = dt.hash
	}
	if len(dirty) >= 4 {
		var wg sync.WaitGroup
		sem := make(chan struct{}, 4)
		for i := range dirty {
			wg.Add(1)
			sem <- struct{}{}
			go func(idx int) {
				defer wg.Done()
				defer func() { <-sem }()
				encodeOne(idx)
			}(i)
		}
		wg.Wait()
	} else {
		for i := range dirty {
			encodeOne(i)
		}
	}
	outTiles := tiles[:0]
	for _, t := range tiles {
		if len(t.Raw) > 0 {
			outTiles = append(outTiles, t)
		}
	}
	if len(outTiles) == 0 {
		return capturedFrame{engine: "dxgi"}, true, nil
	}
	return capturedFrame{tiles: outTiles, w: dstW, h: dstH, isDelta: true, engine: "dxgi"}, false, nil
}

// Estado do seletor automático DXGI -> GDI com cooldown para evitar retry a cada tick em VMs/UAC.
var (
	smartCapMu        sync.Mutex
	dxgiCooldownUntil time.Time
	lastSmartEngine   string
)

// captureDeltaSmart usa DXGI GPU Desktop Duplication por padrão e cai automaticamente para GDI
// em Session 0, UAC, tela bloqueada ou VMs sem D3D11, voltando ao DXGI após cooldown.
func captureDeltaSmart(monitorIdx, scalePercent, quality int, forceKeyframe bool) (capturedFrame, bool, error) {
	smartCapMu.Lock()
	tryDXGI := time.Now().After(dxgiCooldownUntil)
	prevEngine := lastSmartEngine
	smartCapMu.Unlock()

	if tryDXGI {
		fk := forceKeyframe || (prevEngine != "" && prevEngine != "dxgi")
		cf, unchanged, err := captureDeltaDXGI(monitorIdx, scalePercent, quality, fk, 16)
		if err == nil {
			smartCapMu.Lock()
			lastSmartEngine = "dxgi"
			smartCapMu.Unlock()
			return cf, unchanged, nil
		}
		smartCapMu.Lock()
		dxgiCooldownUntil = time.Now().Add(10 * time.Second)
		if lastSmartEngine != "gdi" {
			log.Printf("[RDP] DXGI indisponível (%v) — fallback transparente para GDI HALFTONE", err)
		}
		lastSmartEngine = "gdi"
		smartCapMu.Unlock()
		forceKeyframe = true
	}

	fk := forceKeyframe || (prevEngine != "" && prevEngine != "gdi")
	cf, unchanged, err := captureDeltaGDI(monitorIdx, scalePercent, quality, fk)
	cf.engine = "gdi"
	return cf, unchanged, err
}

// encodeBinaryRDPBody serializa o corpo binário zero-Base64 de um frame:
// [flags(1)][frameType(1)][width(2)][height(2)][payload...]
// flags bit0: 1=DXGI, 0=GDI
// frameType: 0x01=Keyframe JPEG, 0x02=Delta Tiles ([count(1)] + [x(2)y(2)w(2)h(2)len(4)bytes]*)
func encodeBinaryRDPBody(cf capturedFrame) []byte {
	var flags byte
	if cf.engine == "dxgi" {
		flags |= 0x01
	}

	if cf.isDelta && len(cf.tiles) > 0 {
		count := len(cf.tiles)
		if count > 255 {
			count = 255
		}
		total := 7
		for i := 0; i < count; i++ {
			total += 12 + len(cf.tiles[i].Raw)
		}
		buf := make([]byte, total)
		buf[0] = flags
		buf[1] = 0x02 // Delta Tiles
		binary.BigEndian.PutUint16(buf[2:4], uint16(cf.w))
		binary.BigEndian.PutUint16(buf[4:6], uint16(cf.h))
		buf[6] = byte(count)
		off := 7
		for i := 0; i < count; i++ {
			t := cf.tiles[i]
			binary.BigEndian.PutUint16(buf[off:off+2], uint16(t.X))
			binary.BigEndian.PutUint16(buf[off+2:off+4], uint16(t.Y))
			binary.BigEndian.PutUint16(buf[off+4:off+6], uint16(t.W))
			binary.BigEndian.PutUint16(buf[off+6:off+8], uint16(t.H))
			binary.BigEndian.PutUint32(buf[off+8:off+12], uint32(len(t.Raw)))
			copy(buf[off+12:off+12+len(t.Raw)], t.Raw)
			off += 12 + len(t.Raw)
		}
		return buf
	}

	if len(cf.data) == 0 {
		return nil
	}
	buf := make([]byte, 6+len(cf.data))
	buf[0] = flags
	buf[1] = 0x01 // Keyframe JPEG
	binary.BigEndian.PutUint16(buf[2:4], uint16(cf.w))
	binary.BigEndian.PutUint16(buf[4:6], uint16(cf.h))
	copy(buf[6:], cf.data)
	return buf
}

// encodeBinaryRDPFrame empacota um frame para WebSocket Binário Agent -> Backend:
// [0x53 'S'][frameType(1)][flags(1)][sidLen(1)][sessionID...][width(2)][height(2)][payload...]
func encodeBinaryRDPFrame(sessionID string, body []byte) []byte {
	if len(body) < 6 || len(sessionID) == 0 || len(sessionID) > 255 {
		return nil
	}
	sidLen := len(sessionID)
	out := make([]byte, 4+sidLen+len(body)-2)
	out[0] = 0x53    // Magic 'S'
	out[1] = body[1] // frameType (0x01=keyframe, 0x02=delta)
	out[2] = body[0] // flags (bit0=dxgi)
	out[3] = byte(sidLen)
	copy(out[4:4+sidLen], sessionID)
	copy(out[4+sidLen:], body[2:]) // [width(2)][height(2)][payload...]
	return out
}

