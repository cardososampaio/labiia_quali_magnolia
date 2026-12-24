//! The program's message box: a question or a notice in a window of its own,
//! with one to three buttons.
//!
//! The boxes Windows offers write in its small message font and give no way
//! to change it, so on Windows this one is drawn here, with that same font a
//! little larger. It follows the person's own text size, display scale and
//! contrast theme, because font and colours still come from Windows. Enter
//! presses the default button, Tab and the arrows move between them, and Esc
//! or the × answers `cancel`, as in Windows' own.
//!
//! The Mac has no such setting to work around: there the system's own box is
//! used.

use tauri::{AppHandle, WebviewWindow};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Info,
    Warning,
    Error,
    Question,
}

pub struct Message {
    pub kind: Kind,
    /// What is asked or told, in full.
    pub text: String,
    /// More about it, under the text; empty for none.
    pub detail: String,
    /// One to three buttons, from left to right.
    pub buttons: Vec<String>,
    /// The button Enter presses.
    pub default: usize,
    /// What Esc and the × answer.
    pub cancel: usize,
}

impl Message {
    /// A notice with a single button.
    pub fn notice(kind: Kind, text: impl Into<String>, detail: impl Into<String>) -> Message {
        Message { kind, text: text.into(), detail: detail.into(), buttons: vec!["OK".into()], default: 0, cancel: 0 }
    }

    /// A question whose first button goes ahead and whose second does not.
    pub fn question(kind: Kind, text: impl Into<String>, detail: impl Into<String>, go: String, stay: String) -> Message {
        Message { kind, text: text.into(), detail: detail.into(), buttons: vec![go, stay], default: 0, cancel: 1 }
    }

    /// Shows the box over `window` and waits for the answer: the position of
    /// the button. Never call it on the program's main thread while the
    /// windows are in use: on the Mac it would wait for itself.
    pub fn show(self, app: &AppHandle, window: Option<&WebviewWindow>) -> usize {
        #[cfg(windows)]
        {
            let _ = app;
            let owner = window.and_then(|w| w.hwnd().ok()).map(|h| h.0 as isize).unwrap_or(0);
            native::show(&self, owner)
        }
        #[cfg(not(windows))]
        system_box(self, app, window)
    }

    /// The first button of a question.
    pub fn confirmed(self, app: &AppHandle, window: Option<&WebviewWindow>) -> bool {
        self.show(app, window) == 0
    }
}

#[cfg(not(windows))]
fn system_box(m: Message, app: &AppHandle, window: Option<&WebviewWindow>) -> usize {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons as Buttons, MessageDialogKind, MessageDialogResult as Answer};
    let kind = match m.kind {
        Kind::Error => MessageDialogKind::Error,
        Kind::Warning => MessageDialogKind::Warning,
        Kind::Info | Kind::Question => MessageDialogKind::Info,
    };
    let b = &m.buttons;
    let buttons = match b.as_slice() {
        [yes, no, cancel] => Buttons::YesNoCancelCustom(yes.clone(), no.clone(), cancel.clone()),
        [go, stay] => Buttons::OkCancelCustom(go.clone(), stay.clone()),
        [ok] => Buttons::OkCustom(ok.clone()),
        _ => Buttons::Ok,
    };
    let mut dialog = app.dialog().message(&m.detail).title(&m.text).kind(kind).buttons(buttons);
    if let Some(w) = window {
        dialog = dialog.parent(w);
    }
    match dialog.blocking_show_with_result() {
        Answer::Yes | Answer::Ok => 0,
        Answer::No => 1,
        Answer::Custom(label) => b.iter().position(|x| *x == label).unwrap_or(m.cancel),
        _ => m.cancel,
    }
}

#[cfg(windows)]
mod native {
    use super::{Kind, Message};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::*;
    use windows::Win32::System::Diagnostics::Debug::MessageBeep;
    use windows::Win32::UI::HiDpi::*;
    use windows::Win32::UI::Input::KeyboardAndMouse::SetFocus;
    use windows::Win32::UI::Shell::*;
    use windows::Win32::UI::WindowsAndMessaging::*;
    use windows::core::{HSTRING, PCWSTR, w};

    /// How much larger than Windows' message font: 9 points become 10.
    const LARGER: (i32, i32) = (10, 9);
    const FIRST_BUTTON: i32 = 100;
    const TEXT: i32 = 10;
    const DETAIL: i32 = 11;
    /// Sizes at 100% scale.
    const MARGIN: i32 = 19;
    const ICON: i32 = 32;
    const GAP: i32 = 11;
    const FOOTER: i32 = 51;
    const BUTTON_HEIGHT: i32 = 29;
    const BUTTON_WIDTH: i32 = 86;
    const BUTTON_PADDING: i32 = 16;
    /// The text's width; a wider one is only taken when it would be too tall.
    const WIDTHS: [i32; 3] = [360, 520, 700];

    struct State<'a> {
        message: &'a Message,
        owner: HWND,
        fonts: [HFONT; 2],
        icon: HICON,
        /// Where the white part ends and the buttons' strip begins.
        footer_top: i32,
    }

    pub fn show(message: &Message, owner: isize) -> usize {
        // Aligned to four bytes, as Windows wants the template: the header,
        // then no menu, the usual class and no title, all as empty words.
        #[repr(C, align(4))]
        struct Template(DLGTEMPLATE, [u16; 3]);
        let template = Template(
            DLGTEMPLATE { style: (WS_POPUP | WS_CAPTION | WS_SYSMENU).0 | (DS_MODALFRAME | DS_SETFOREGROUND) as u32, dwExtendedStyle: 0, cdit: 0, x: 0, y: 0, cx: 100, cy: 50 },
            [0; 3],
        );
        let owner = HWND(owner as _);
        let mut state = State { message, owner, fonts: [HFONT::default(); 2], icon: HICON::default(), footer_top: 0 };
        let answer = unsafe {
            DialogBoxIndirectParamW(None, &template.0, (!owner.is_invalid()).then_some(owner), Some(procedure), LPARAM(&mut state as *mut State as isize))
        };
        for font in state.fonts {
            if !font.is_invalid() {
                let _ = unsafe { DeleteObject(font.into()) };
            }
        }
        free_icon(state.icon);
        // 0 and -1 say that the box could not be shown.
        if answer < 1 { system(message, owner) } else { answer as usize - 1 }
    }

    fn free_icon(icon: HICON) {
        if !icon.is_invalid() {
            let _ = unsafe { DestroyIcon(icon) };
        }
    }

    /// Windows' own box, for when this one cannot be shown: a question is
    /// never answered without having been seen.
    fn system(m: &Message, owner: HWND) -> usize {
        let text = HSTRING::from(if m.detail.is_empty() { m.text.clone() } else { format!("{}\n\n{}", m.text, m.detail) });
        let buttons = match m.buttons.len() {
            3 => MB_YESNOCANCEL,
            2 => MB_YESNO,
            _ => MB_OK,
        };
        match unsafe { MessageBoxW(Some(owner), &text, w!("labiia_quali"), buttons) } {
            IDYES => 0,
            IDNO => 1,
            _ => m.cancel,
        }
    }

    fn wide(text: &str) -> HSTRING {
        // Windows' controls start a new line only at both characters.
        HSTRING::from(text.replace("\r\n", "\n").replace('\n', "\r\n"))
    }

    unsafe fn state<'a>(dialog: HWND) -> Option<&'a mut State<'a>> {
        unsafe { (GetWindowLongPtrW(dialog, GWLP_USERDATA) as *mut State).as_mut() }
    }

    fn dpi(dialog: HWND) -> i32 {
        match unsafe { GetDpiForWindow(dialog) } {
            0 => 96,
            d => d as i32,
        }
    }

    /// Windows' message font for the scale, larger; `strong` for the text
    /// that has a detail under it.
    fn font(dpi: i32, strong: bool) -> HFONT {
        let mut metrics = NONCLIENTMETRICSW { cbSize: size_of::<NONCLIENTMETRICSW>() as u32, ..Default::default() };
        let read = unsafe { SystemParametersInfoForDpi(SPI_GETNONCLIENTMETRICS.0, metrics.cbSize, Some(&mut metrics as *mut _ as _), 0, dpi as u32) };
        let mut font = metrics.lfMessageFont;
        if read.is_err() {
            font.lfHeight = -(9 * dpi / 72);
        }
        font.lfHeight = font.lfHeight * LARGER.0 / LARGER.1;
        if strong {
            font.lfWeight = 600;
        }
        unsafe { CreateFontIndirectW(&font) }
    }

    /// Windows' own sign for the kind of message, drawn for this size.
    fn icon(kind: Kind, size: i32) -> HICON {
        let which = match kind {
            Kind::Info => SIID_INFO,
            Kind::Warning => SIID_WARNING,
            Kind::Error => SIID_ERROR,
            Kind::Question => SIID_HELP,
        };
        let mut place = SHSTOCKICONINFO { cbSize: size_of::<SHSTOCKICONINFO>() as u32, ..Default::default() };
        let mut icon = [HICON::default()];
        unsafe {
            if SHGetStockIconInfo(which, SHGSI_ICONLOCATION, &mut place).is_ok() {
                PrivateExtractIconsW(&place.szPath, place.iIcon, size, size, Some(&mut icon), None, 0);
            }
        }
        icon[0]
    }

    fn measure(dialog: HWND, font: HFONT, text: &str, width: i32) -> (i32, i32) {
        if text.is_empty() {
            return (0, 0);
        }
        let mut text: Vec<u16> = wide(text).to_vec();
        let mut rect = RECT { right: width, ..Default::default() };
        unsafe {
            let dc = GetDC(Some(dialog));
            let old = SelectObject(dc, font.into());
            DrawTextW(dc, &mut text, &mut rect, DT_CALCRECT | DT_WORDBREAK | DT_NOPREFIX | DT_EDITCONTROL);
            SelectObject(dc, old);
            ReleaseDC(Some(dialog), dc);
        }
        (rect.right, rect.bottom)
    }

    /// The part of the screen the box may use: that of the window it is over.
    fn work_area(near: HWND) -> RECT {
        let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        unsafe {
            let _ = GetMonitorInfoW(MonitorFromWindow(near, MONITOR_DEFAULTTOPRIMARY), &mut info);
        }
        info.rcWork
    }

    unsafe fn child(dialog: HWND, class: PCWSTR, text: &str, style: u32, id: i32) {
        let _ = unsafe {
            CreateWindowExW(WINDOW_EX_STYLE(0), class, &wide(text), WS_CHILD | WS_VISIBLE | WINDOW_STYLE(style), 0, 0, 0, 0, Some(dialog), Some(HMENU(id as _)), None, None)
        };
    }

    unsafe fn put(dialog: HWND, id: i32, font: HFONT, x: i32, y: i32, width: i32, height: i32) {
        unsafe {
            if let Ok(control) = GetDlgItem(Some(dialog), id) {
                SendMessageW(control, WM_SETFONT, Some(WPARAM(font.0 as usize)), Some(LPARAM(1)));
                let _ = SetWindowPos(control, None, x, y, width, height, SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
            }
        }
    }

    /// A scroll bar only for a detail that does not fit.
    unsafe fn scroll(dialog: HWND, needed: bool) {
        unsafe {
            if let Ok(control) = GetDlgItem(Some(dialog), DETAIL) {
                let style = GetWindowLongPtrW(control, GWL_STYLE);
                let bar = WS_VSCROLL.0 as isize;
                SetWindowLongPtrW(control, GWL_STYLE, if needed { style | bar } else { style & !bar });
            }
        }
    }

    /// Sizes and places everything for the scale of the screen the box is on.
    /// `centre` puts the box over the middle of its owner.
    unsafe fn arrange(dialog: HWND, state: &mut State, centre: bool) {
        let dpi = dpi(dialog);
        let px = |v: i32| v * dpi / 96;
        let m = state.message;
        let old = std::mem::replace(&mut state.fonts, [font(dpi, !m.detail.is_empty()), font(dpi, false)]);
        free_icon(std::mem::replace(&mut state.icon, icon(m.kind, px(ICON))));
        let area = work_area(if state.owner.is_invalid() { dialog } else { state.owner });
        let (area_width, area_height) = (area.right - area.left, area.bottom - area.top);
        let left = px(MARGIN) + px(ICON) + px(GAP);
        let tallest = area_height * 3 / 4 - px(FOOTER) - 2 * px(MARGIN);
        let gap = if m.detail.is_empty() { 0 } else { px(GAP) };
        // Room for the scroll bar a very long detail gets.
        let widest = area_width * 9 / 10 - left - px(MARGIN);
        let mut fit = (0, (0, 0), (0, 0));
        for width in WIDTHS {
            let width = px(width).min(widest);
            fit = (width, measure(dialog, state.fonts[0], &m.text, width), measure(dialog, state.fonts[1], &m.detail, width - px(GAP)));
            if fit.1.1 + gap + fit.2.1 <= tallest {
                break;
            }
        }
        let (width, text, detail) = fit;
        let text_height = text.1.min(tallest);
        let detail_height = if m.detail.is_empty() { 0 } else { detail.1.min((tallest - text_height - gap).max(px(60))) };

        let buttons: Vec<i32> = m.buttons.iter().map(|b| (measure(dialog, state.fonts[1], b, widest).0 + 2 * px(BUTTON_PADDING)).max(px(BUTTON_WIDTH))).collect();
        let between = px(8);
        let row = buttons.iter().sum::<i32>() + between * (buttons.len() as i32 - 1);
        // As wide as what it holds, and never so narrow that the title is cut.
        let used = text.0.max(detail.0 + if m.detail.is_empty() { 0 } else { px(GAP) }).min(width);
        let client_width = (left + used + px(MARGIN)).max(row + 2 * px(MARGIN)).max(px(272));
        let body = (text_height + gap + detail_height).max(px(ICON));
        state.footer_top = body + 2 * px(MARGIN);
        let client_height = state.footer_top + px(FOOTER);

        unsafe {
            // A single line sits level with the middle of the icon.
            let top = px(MARGIN) + if m.detail.is_empty() { (body - text_height) / 2 } else { 0 };
            put(dialog, TEXT, state.fonts[0], left, top, client_width - left - px(MARGIN), text_height);
            scroll(dialog, detail.1 > detail_height);
            put(dialog, DETAIL, state.fonts[1], left, top + text_height + gap, client_width - left - px(MARGIN), detail_height);
            if let Ok(control) = GetDlgItem(Some(dialog), DETAIL) {
                // In line with the text above it.
                const EM_SETMARGINS: u32 = 0xD3;
                SendMessageW(control, EM_SETMARGINS, Some(WPARAM(3)), Some(LPARAM(0)));
            }
            let mut x = client_width - px(MARGIN) - row;
            for (i, w) in buttons.iter().enumerate() {
                put(dialog, FIRST_BUTTON + i as i32, state.fonts[1], x, state.footer_top + (px(FOOTER) - px(BUTTON_HEIGHT)) / 2, *w, px(BUTTON_HEIGHT));
                x += w + between;
            }
            for f in old {
                if !f.is_invalid() {
                    let _ = DeleteObject(f.into());
                }
            }
            let mut frame = RECT { left: 0, top: 0, right: client_width, bottom: client_height };
            let style = WINDOW_STYLE(GetWindowLongPtrW(dialog, GWL_STYLE) as u32);
            let ex = WINDOW_EX_STYLE(GetWindowLongPtrW(dialog, GWL_EXSTYLE) as u32);
            let _ = AdjustWindowRectExForDpi(&mut frame, style, false, ex, dpi as u32);
            let (w, h) = (frame.right - frame.left, frame.bottom - frame.top);
            let mut over = area;
            if !state.owner.is_invalid() && !IsIconic(state.owner).as_bool() {
                let _ = GetWindowRect(state.owner, &mut over);
            }
            let x = ((over.left + over.right - w) / 2).clamp(area.left, (area.right - w).max(area.left));
            let y = ((over.top + over.bottom - h) / 2).clamp(area.top, (area.bottom - h).max(area.top));
            let keep = if centre { SET_WINDOW_POS_FLAGS(0) } else { SWP_NOMOVE };
            let _ = SetWindowPos(dialog, None, x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE | keep);
            let _ = InvalidateRect(Some(dialog), None, true);
        }
    }

    unsafe fn open(dialog: HWND, state: &mut State) {
        let m = state.message;
        let sound = match m.kind {
            Kind::Info => MB_ICONINFORMATION,
            Kind::Warning => MB_ICONWARNING,
            Kind::Error => MB_ICONERROR,
            Kind::Question => MB_ICONQUESTION,
        };
        unsafe {
            let _ = SetWindowTextW(dialog, w!("labiia_quali"));
            // The sizes are worked out here for each scale, not by Windows.
            let _ = SetDialogDpiChangeBehavior(dialog, DDC_DISABLE_ALL, DDC_DISABLE_ALL);
            const NO_PREFIX: u32 = 0x80; // SS_NOPREFIX: an & in a name is an &
            const EDIT_CONTROL: u32 = 0x2000; // SS_EDITCONTROL: breaks lines as measured
            child(dialog, w!("STATIC"), &m.text, NO_PREFIX | EDIT_CONTROL, TEXT);
            if !m.detail.is_empty() {
                // Read-only text that scrolls by itself when it is too long for the screen.
                child(dialog, w!("EDIT"), &m.detail, (ES_MULTILINE | ES_READONLY | ES_AUTOVSCROLL) as u32, DETAIL);
            }
            for (i, label) in m.buttons.iter().enumerate() {
                let style = if i == m.default { BS_DEFPUSHBUTTON } else { BS_PUSHBUTTON };
                child(dialog, w!("BUTTON"), &label.replace('&', "&&"), style as u32 | WS_TABSTOP.0, FIRST_BUTTON + i as i32);
            }
            arrange(dialog, state, true);
            let _ = MessageBeep(sound);
            SendMessageW(dialog, DM_SETDEFID, Some(WPARAM((FIRST_BUTTON + m.default as i32) as usize)), None);
            if let Ok(button) = GetDlgItem(Some(dialog), FIRST_BUTTON + m.default as i32) {
                let _ = SetFocus(Some(button));
                // Drawn as the one Enter presses: Windows takes the look
                // away from a button made after the dialog.
                SendMessageW(button, BM_SETSTYLE, Some(WPARAM(BS_DEFPUSHBUTTON as usize)), Some(LPARAM(1)));
            }
        }
    }

    unsafe extern "system" fn procedure(dialog: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> isize {
        unsafe {
            if message == WM_INITDIALOG {
                SetWindowLongPtrW(dialog, GWLP_USERDATA, lparam.0);
                if let Some(state) = state(dialog) {
                    open(dialog, state);
                }
                return 0; // the focus was set here
            }
            let Some(state) = state(dialog) else { return 0 };
            match message {
                WM_COMMAND => {
                    let id = (wparam.0 & 0xffff) as i32;
                    let chosen = if id == IDCANCEL.0 { state.message.cancel as i32 } else { id - FIRST_BUTTON };
                    if (0..state.message.buttons.len() as i32).contains(&chosen) {
                        let _ = EndDialog(dialog, chosen as isize + 1);
                        return 1;
                    }
                    0
                }
                WM_CLOSE => {
                    let _ = EndDialog(dialog, state.message.cancel as isize + 1);
                    1
                }
                WM_DPICHANGED => {
                    arrange(dialog, state, false);
                    1
                }
                WM_ERASEBKGND => {
                    let dc = HDC(wparam.0 as _);
                    let mut all = RECT::default();
                    let _ = GetClientRect(dialog, &mut all);
                    FillRect(dc, &RECT { bottom: state.footer_top, ..all }, GetSysColorBrush(COLOR_WINDOW));
                    FillRect(dc, &RECT { top: state.footer_top, ..all }, GetSysColorBrush(COLOR_BTNFACE));
                    let px = |v: i32| v * dpi(dialog) / 96;
                    let _ = DrawIconEx(dc, px(MARGIN), px(MARGIN), state.icon, px(ICON), px(ICON), 0, None, DI_NORMAL);
                    let _ = SetWindowLongPtrW(dialog, WINDOW_LONG_PTR_INDEX(0), LRESULT(1).0);
                    1
                }
                WM_CTLCOLORSTATIC => {
                    let dc = HDC(wparam.0 as _);
                    SetTextColor(dc, windows::Win32::Foundation::COLORREF(GetSysColor(COLOR_WINDOWTEXT)));
                    SetBkColor(dc, windows::Win32::Foundation::COLORREF(GetSysColor(COLOR_WINDOW)));
                    GetSysColorBrush(COLOR_WINDOW).0 as isize
                }
                WM_CTLCOLORBTN => GetSysColorBrush(COLOR_BTNFACE).0 as isize,
                _ => 0,
            }
        }
    }
}
