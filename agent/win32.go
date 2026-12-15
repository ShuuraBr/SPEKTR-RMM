package main

import (
	"bytes"
	"golang.org/x/text/encoding/charmap"
	"golang.org/x/text/transform"
	"io"
	"syscall"
	"unsafe"
)

var (
	modKernel32                      = syscall.NewLazyDLL("kernel32.dll")
	modAdvapi32                      = syscall.NewLazyDLL("advapi32.dll")
	modWtsapi32                      = syscall.NewLazyDLL("wtsapi32.dll")
	procGlobalMemStatusEx            = modKernel32.NewProc("GlobalMemoryStatusEx")
	procGetCurrentThreadId           = modKernel32.NewProc("GetCurrentThreadId")
	procWTSGetActiveConsoleSessionId = modKernel32.NewProc("WTSGetActiveConsoleSessionId")
	procWTSQueryUserToken            = modWtsapi32.NewProc("WTSQueryUserToken")
	procWTSQuerySessionInformation   = modWtsapi32.NewProc("WTSQuerySessionInformationW")
	procWTSFreeMemory                = modWtsapi32.NewProc("WTSFreeMemory")
	procWTSEnumerateSessions         = modWtsapi32.NewProc("WTSEnumerateSessionsW")
	procCreateProcessAsUser          = modAdvapi32.NewProc("CreateProcessAsUserW")
	procDuplicateTokenEx             = modAdvapi32.NewProc("DuplicateTokenEx")
	procGetLogicalDrives             = modKernel32.NewProc("GetLogicalDrives")
	procGetDriveTypeW                = modKernel32.NewProc("GetDriveTypeW")
	procGetDiskFreeSpaceExW          = modKernel32.NewProc("GetDiskFreeSpaceExW")
	procGetVolumeInformationW        = modKernel32.NewProc("GetVolumeInformationW")
	procCreateToolhelp32Snapshot     = modKernel32.NewProc("CreateToolhelp32Snapshot")
	procGetTickCount64               = modKernel32.NewProc("GetTickCount64")
	procProcess32FirstW              = modKernel32.NewProc("Process32FirstW")
	procProcess32NextW               = modKernel32.NewProc("Process32NextW")
	procProcessIdToSessionId         = modKernel32.NewProc("ProcessIdToSessionId")
	procOpenProcess                  = modKernel32.NewProc("OpenProcess")
	procOpenProcessToken2            = modAdvapi32.NewProc("OpenProcessToken")
	modUser32                        = syscall.NewLazyDLL("user32.dll")
	modGdi32                         = syscall.NewLazyDLL("gdi32.dll")
	modPsapi                         = syscall.NewLazyDLL("psapi.dll")
	procGetProcessMemoryInfo         = modPsapi.NewProc("GetProcessMemoryInfo")
	procGetDC                        = modUser32.NewProc("GetDC")
	procReleaseDC                    = modUser32.NewProc("ReleaseDC")
	procGetSystemMetrics             = modUser32.NewProc("GetSystemMetrics")
	procEnumDisplayMonitors          = modUser32.NewProc("EnumDisplayMonitors")
	procCreateCompatibleDC           = modGdi32.NewProc("CreateCompatibleDC")
	procCreateCompatibleBitmap       = modGdi32.NewProc("CreateCompatibleBitmap")
	procSelectObject                 = modGdi32.NewProc("SelectObject")
	procGetDIBits                    = modGdi32.NewProc("GetDIBits")
	procDeleteDC                     = modGdi32.NewProc("DeleteDC")
	procDeleteObject                 = modGdi32.NewProc("DeleteObject")
	procSendInput                    = modUser32.NewProc("SendInput")
	procWindowFromPoint              = modUser32.NewProc("WindowFromPoint")
	procScreenToClient               = modUser32.NewProc("ScreenToClient")
	procPostMessage                  = modUser32.NewProc("PostMessageW")
	procMapVirtualKey                = modUser32.NewProc("MapVirtualKeyW")
	procStretchBlt                   = modGdi32.NewProc("StretchBlt")
	procSetStretchBltMode            = modGdi32.NewProc("SetStretchBltMode")
	procSetBrushOrgEx                = modGdi32.NewProc("SetBrushOrgEx")
	procBitBlt                       = modGdi32.NewProc("BitBlt")
	procCreateDC                     = modGdi32.NewProc("CreateDCW")
	procSetThreadDesktop             = modUser32.NewProc("SetThreadDesktop")
	procGetThreadDesktop             = modUser32.NewProc("GetThreadDesktop")
	procCloseDesktop                 = modUser32.NewProc("CloseDesktop")
	procOpenClipboard                = modUser32.NewProc("OpenClipboard")
	procCloseClipboard               = modUser32.NewProc("CloseClipboard")
	procEmptyClipboard                = modUser32.NewProc("EmptyClipboard")
	procGetClipboardData             = modUser32.NewProc("GetClipboardData")
	procSetClipboardData             = modUser32.NewProc("SetClipboardData")
	procGlobalAlloc                  = modKernel32.NewProc("GlobalAlloc")
	procGlobalLock                   = modKernel32.NewProc("GlobalLock")
	procGlobalUnlock                 = modKernel32.NewProc("GlobalUnlock")
	procSetProcessDpiAwarenessCtx    = modUser32.NewProc("SetProcessDpiAwarenessContext")
	procSetProcessDPIAware           = modUser32.NewProc("SetProcessDPIAware")
)

func getSystemUptimeHours() float64 {
	r, _, _ := procGetTickCount64.Call()
	if r == 0 {
		return 0
	}
	return float64(r) / (1000.0 * 3600.0)
}

const (
	CF_UNICODETEXT           = 13
	GMEM_MOVEABLE            = 0x0002
	SRCCOPY                  = 0x00CC0020
	HALFTONE                 = 4
	DIB_RGB_COLORS           = 0
	SM_CXVIRTUALSCREEN       = 78
	SM_CYVIRTUALSCREEN       = 79
	SM_XVIRTUALSCREEN        = 76
	SM_YVIRTUALSCREEN        = 77
	INPUT_MOUSE              = 0
	INPUT_KEYBOARD           = 1
	MOUSEEVENTF_MOVE         = 0x0001
	MOUSEEVENTF_LEFTDOWN     = 0x0002
	MOUSEEVENTF_LEFTUP       = 0x0004
	MOUSEEVENTF_RIGHTDOWN    = 0x0008
	MOUSEEVENTF_RIGHTUP      = 0x0010
	MOUSEEVENTF_ABSOLUTE     = 0x8000
	MOUSEEVENTF_VIRTUALDESK  = 0x4000
	KEYEVENTF_KEYUP          = 0x0002
	DESKTOP_ALL_ACCESS       = 0x01FF
	WINSTA_ALL_ACCESS        = 0x037F
	TOKEN_ALL_ACCESS         = 0xF01FF
	SECURITY_IMPERSONATION   = 2
	TOKEN_TYPE_PRIMARY       = 1
	FILE_FLAG_OVERLAPPED     = 0x40000000
	PIPE_UNLIMITED_INSTANCES = 255
)

type memoryStatusEx struct {
	dwLength                uint32
	dwMemoryLoad            uint32
	ullTotalPhys            uint64
	ullAvailPhys            uint64
	ullTotalPageFile        uint64
	ullAvailPageFile        uint64
	ullTotalVirtual         uint64
	ullAvailVirtual         uint64
	ullAvailExtendedVirtual uint64
}

func getMemoryStatus() (totalMB, usedMB uint64, pct float64) {
	var ms memoryStatusEx
	ms.dwLength = uint32(unsafe.Sizeof(ms))
	procGlobalMemStatusEx.Call(uintptr(unsafe.Pointer(&ms)))
	totalMB = ms.ullTotalPhys / (1024 * 1024)
	availMB := ms.ullAvailPhys / (1024 * 1024)
	if totalMB > 0 {
		usedMB = totalMB - availMB
		pct = float64(usedMB) / float64(totalMB) * 100
	}
	return
}

type BITMAPINFOHEADER struct {
	BiSize, BiWidth, BiHeight        int32
	BiPlanes, BiBitCount             uint16
	BiCompression, BiSizeImage       uint32
	BiXPelsPerMeter, BiYPelsPerMeter int32
	BiClrUsed, BiClrImportant        uint32
}
type BITMAPINFO struct {
	BmiHeader BITMAPINFOHEADER
	BmiColors [1]uint32
}
type MOUSEINPUT struct {
	Dx, Dy                   int32
	MouseData, DwFlags, Time uint32
	DwExtraInfo              uintptr
}
type KEYBDINPUT struct {
	WVk, WScan    uint16
	DwFlags, Time uint32
	DwExtraInfo   uintptr
	_             [8]byte
}
type INPUT_MOUSE_STRUCT struct {
	Type uint32
	_    [4]byte
	Mi   MOUSEINPUT
}
type INPUT_KEY_STRUCT struct {
	Type uint32
	_    [4]byte
	Ki   KEYBDINPUT
}
type RDPMonitorInfo struct {
	Index  int    `json:"index"`
	X      int    `json:"x"`
	Y      int    `json:"y"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
	Name   string `json:"name"`
}

// capturedFrame contém um frame JPEG com dimensões
type RDPTile struct {
	X   int    `json:"x"`
	Y   int    `json:"y"`
	W   int    `json:"w"`
	H   int    `json:"h"`
	D   string `json:"d,omitempty"`
	Raw []byte `json:"-"`
}

type capturedFrame struct {
	data    []byte
	tiles   []RDPTile
	rawBin  []byte // [flags(1)][frameType(1)][w(2)][h(2)][payload...] pronto para WS binário zero-copy
	isDelta bool
	engine  string // "dxgi" ou "gdi"
	w, h    int
}


func decodeWindows(b []byte) string {
	r := transform.NewReader(bytes.NewReader(b), charmap.CodePage850.NewDecoder())
	out, err := io.ReadAll(r)
	if err != nil {
		return string(b)
	}
	return string(out)
}

