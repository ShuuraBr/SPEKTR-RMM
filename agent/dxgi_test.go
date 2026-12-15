package main

import (
	"bytes"
	"encoding/binary"
	"image"
	"os"
	"testing"
	"time"
)

func TestCopyBGRAToRGBAIdentityAndDownscale(t *testing.T) {
	// 4x2 BGRA image: pixel (0,0) = BGR(10, 20, 30) -> RGB(30, 20, 10)
	srcW, srcH := 4, 2
	rowPitch := srcW * 4
	src := make([]byte, rowPitch*srcH)
	for i := 0; i < len(src); i += 4 {
		src[i] = 10   // B
		src[i+1] = 20 // G
		src[i+2] = 30 // R
		src[i+3] = 255
	}

	dst := image.NewRGBA(image.Rect(0, 0, srcW, srcH))
	copyBGRAToRGBA(src, rowPitch, srcW, srcH, dst)
	if dst.Pix[0] != 30 || dst.Pix[1] != 20 || dst.Pix[2] != 10 || dst.Pix[3] != 255 {
		t.Fatalf("identity BGRA->RGBA mismatch: got %v", dst.Pix[:4])
	}

	scaled := image.NewRGBA(image.Rect(0, 0, 2, 1))
	copyBGRAToRGBA(src, rowPitch, srcW, srcH, scaled)
	if scaled.Pix[0] != 30 || scaled.Pix[1] != 20 || scaled.Pix[2] != 10 || scaled.Pix[3] != 255 {
		t.Fatalf("bilinear downscale mismatch: got %v", scaled.Pix[:4])
	}

	// Partial dirty-rect update: only (2,1)-(4,2) should be touched, pixel (0,0) stays zero
	partial := image.NewRGBA(image.Rect(0, 0, srcW, srcH))
	copyBGRAToRGBARect(src, rowPitch, srcW, srcH, partial, 2, 1, 4, 2)
	if partial.Pix[0] != 0 || partial.Pix[3] != 0 {
		t.Fatalf("pixel outside dirty rect was modified: %v", partial.Pix[:4])
	}
	off := 1*partial.Stride + 2*4
	if partial.Pix[off] != 30 || partial.Pix[off+1] != 20 || partial.Pix[off+2] != 10 {
		t.Fatalf("pixel inside dirty rect mismatch: %v", partial.Pix[off:off+4])
	}
}

func TestEncodeBinaryRDPFrameKeyframeAndDelta(t *testing.T) {
	// 1. Keyframe DXGI
	kf := capturedFrame{
		data:    []byte{0xFF, 0xD8, 0xFF, 0xE0, 0x01, 0x02},
		w:       1920,
		h:       1080,
		isDelta: false,
		engine:  "dxgi",
	}
	body := encodeBinaryRDPBody(kf)
	pkt := encodeBinaryRDPFrame("sess-123", body)
	if pkt == nil {
		t.Fatal("expected non-nil keyframe packet")
	}
	if pkt[0] != 0x53 || pkt[1] != 0x01 || pkt[2] != 0x01 || pkt[3] != 8 {
		t.Fatalf("unexpected keyframe header: %x", pkt[:4])
	}
	if string(pkt[4:12]) != "sess-123" {
		t.Fatalf("sessionID mismatch: %q", string(pkt[4:12]))
	}
	w := binary.BigEndian.Uint16(pkt[12:14])
	h := binary.BigEndian.Uint16(pkt[14:16])
	if w != 1920 || h != 1080 {
		t.Fatalf("dimensions mismatch: %dx%d", w, h)
	}
	if !bytes.Equal(pkt[16:], kf.data) {
		t.Fatalf("jpeg payload mismatch")
	}

	// 2. Delta Tiles GDI
	df := capturedFrame{
		w:       1280,
		h:       720,
		isDelta: true,
		engine:  "gdi",
		tiles: []RDPTile{
			{X: 160, Y: 120, W: 160, H: 120, Raw: []byte{0xAA, 0xBB, 0xCC}},
			{X: 320, Y: 240, W: 160, H: 120, Raw: []byte{0x11, 0x22}},
		},
	}
	dbody := encodeBinaryRDPBody(df)
	dpkt := encodeBinaryRDPFrame("s1", dbody)
	if dpkt[0] != 0x53 || dpkt[1] != 0x02 || dpkt[2] != 0x00 || dpkt[3] != 2 {
		t.Fatalf("unexpected delta header: %x", dpkt[:4])
	}
	off := 4 + 2 // magic+type+flags+sidLen+sid
	if binary.BigEndian.Uint16(dpkt[off:off+2]) != 1280 || binary.BigEndian.Uint16(dpkt[off+2:off+4]) != 720 {
		t.Fatalf("delta dims mismatch")
	}
	if dpkt[off+4] != 2 {
		t.Fatalf("expected 2 tiles, got %d", dpkt[off+4])
	}
	t0Off := off + 5
	if binary.BigEndian.Uint16(dpkt[t0Off:t0Off+2]) != 160 || binary.BigEndian.Uint32(dpkt[t0Off+8:t0Off+12]) != 3 {
		t.Fatalf("tile 0 metadata mismatch")
	}
	if !bytes.Equal(dpkt[t0Off+12:t0Off+15], []byte{0xAA, 0xBB, 0xCC}) {
		t.Fatalf("tile 0 payload mismatch")
	}
}

func TestDXGILiveMultiFrame(t *testing.T) {
	if os.Getenv("SPEKTR_TEST_LIVE_DXGI") != "1" {
		t.Skip("set SPEKTR_TEST_LIVE_DXGI=1 to run live DXGI GPU test")
	}
	sc := initSecondCursor("TestOp")
	if sc != nil {
		defer sc.Destroy()
	}
	for i := 0; i < 8; i++ {
		if sc != nil {
			sc.Move(100+i*120, 100+i*60)
		}
		time.Sleep(40 * time.Millisecond)
		start := time.Now()
		cf, unchanged, err := captureDeltaDXGI(0, 100, 78, i == 0, 33)
		t.Logf("frame %d: dur=%v unchanged=%v err=%v isDelta=%v w=%d h=%d bytes=%d tiles=%d",
			i, time.Since(start), unchanged, err, cf.isDelta, cf.w, cf.h, len(cf.data), len(cf.tiles))
		if err != nil {
			t.Fatalf("frame %d failed: %v", i, err)
		}
	}
}
