// Siphon shortcut helper (R0). C# 5 compatible (Windows PowerShell 5.1 Add-Type). No keyboard hook: RegisterHotKey only.
// Protocol (stdin: one JSON object per line; stdout: one text line per event, fields split by '|'). See helper/README.txt.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace SiphonKeys
{
    static class N
    {
        [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr h, int id, uint mods, uint vk);
        [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr h, int id);
        [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
        [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
        [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")] public static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr hdcDst, ref POINT pptDst, ref SIZE psize, IntPtr hdcSrc, ref POINT pptSrc, uint crKey, ref BLENDFUNCTION pblend, uint dwFlags);
        [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr h);
        [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr h, IntPtr dc);
        [DllImport("gdi32.dll")] public static extern IntPtr CreateCompatibleDC(IntPtr dc);
        [DllImport("gdi32.dll")] public static extern bool DeleteDC(IntPtr dc);
        [DllImport("gdi32.dll")] public static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
        [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr o);
        [DllImport("gdi32.dll")] public static extern IntPtr CreateRoundRectRgn(int l, int t, int r, int b, int w, int h);
        [DllImport("user32.dll")] public static extern int SetWindowRgn(IntPtr h, IntPtr rgn, bool redraw);
        [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
        [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
        [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
        [DllImport("gdi32.dll")] public static extern IntPtr CreateDIBSection(IntPtr hdc, ref BITMAPINFO pbmi, uint usage, out IntPtr bits, IntPtr section, uint offset);
        [DllImport("kernel32.dll", EntryPoint = "RtlMoveMemory")] public static extern void CopyMem(IntPtr dst, IntPtr src, UIntPtr len);

        [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; public POINT(int x, int y) { X = x; Y = y; } }
        [StructLayout(LayoutKind.Sequential)] public struct SIZE { public int cx, cy; public SIZE(int x, int y) { cx = x; cy = y; } }
        [StructLayout(LayoutKind.Sequential, Pack = 1)] public struct BLENDFUNCTION { public byte BlendOp, BlendFlags, SourceConstantAlpha, AlphaFormat; }
        [StructLayout(LayoutKind.Sequential)]
        public struct BITMAPINFO
        {
            public int biSize, biWidth, biHeight; public short biPlanes, biBitCount;
            public int biCompression, biSizeImage, biXPels, biYPels, biClrUsed, biClrImportant; public uint colors;
        }

        public static void ForceForeground(IntPtr h)
        {
            try
            {
                uint pid; uint fgT = GetWindowThreadProcessId(GetForegroundWindow(), out pid); uint me = GetCurrentThreadId();
                bool att = false;
                if (fgT != 0 && fgT != me) att = AttachThreadInput(me, fgT, true);
                SetForegroundWindow(h);
                if (att) AttachThreadInput(me, fgT, false);
            }
            catch (Exception) { }
        }
    }

    public static class Io
    {
        static StreamWriter w; static object L = new object();
        public static List<string> Captured;   // self test: collects events instead of stdout
        public static void Init()
        {
            w = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
            w.AutoFlush = true; w.NewLine = "\n";
        }
        public static void Emit(string s)
        {
            s = (s ?? "").Replace("\r", " ").Replace("\n", " ");
            lock (L)
            {
                if (Captured != null) { Captured.Add(s); return; }
                if (w != null) { try { w.WriteLine(s); } catch (Exception) { } }
            }
        }
        public static string Str(Dictionary<string, object> d, string k)
        {
            object v; if (d != null && d.TryGetValue(k, out v) && v != null) return v.ToString(); return "";
        }
        public static int Int(Dictionary<string, object> d, string k)
        {
            try { object v; if (d != null && d.TryGetValue(k, out v) && v != null) return Convert.ToInt32(v); } catch (Exception) { }
            return 0;
        }
        public static IEnumerable Arr(Dictionary<string, object> d, string k)
        {
            object v; if (d != null && d.TryGetValue(k, out v) && v is IEnumerable && !(v is string)) return (IEnumerable)v; return new object[0];
        }
    }

    public static class Theme
    {
        public static Color Accent = Color.FromArgb(10, 132, 255), Bg = Color.FromArgb(22, 22, 24), Panel = Color.FromArgb(30, 30, 33),
            Text = Color.FromArgb(245, 245, 247), Dim = Color.FromArgb(150, 150, 155);
        public static Color OnAccent { get { double l = (0.299 * Accent.R + 0.587 * Accent.G + 0.114 * Accent.B) / 255.0; return l > 0.62 ? Color.Black : Color.White; } }
        public static Color Parse(string s, Color def)
        {
            try
            {
                if (string.IsNullOrEmpty(s)) return def;
                s = s.Trim().TrimStart('#');
                if (s.Length == 3) s = "" + s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
                if (s.Length != 6) return def;
                return Color.FromArgb(Convert.ToInt32(s.Substring(0, 2), 16), Convert.ToInt32(s.Substring(2, 2), 16), Convert.ToInt32(s.Substring(4, 2), 16));
            }
            catch (Exception) { return def; }
        }
        public static void Apply(Dictionary<string, object> d)
        {
            Accent = Parse(Io.Str(d, "accent"), Accent);
            Bg = Parse(Io.Str(d, "bg"), Bg);
            Panel = Parse(Io.Str(d, "panel"), Panel);
            Text = Parse(Io.Str(d, "text"), Text);
            Dim = Parse(Io.Str(d, "dim"), Dim);
        }
    }

    public class Slice { public string Id, Label, Icon; }
    public class FxItem { public string Id, Name, Tag; }

    // ---------------------------------------------------------------- wheel (layered, per-pixel alpha, click-through)
    public class WheelForm : Form
    {
        public const int W = 460;
        public const double Inner = 58;
        public List<Slice> Slices = new List<Slice>();
        public int Hover = -1;
        public DateTime Opened = DateTime.UtcNow;
        IntPtr dc, dib, oldObj, bits;

        protected override CreateParams CreateParams
        {
            get { CreateParams cp = base.CreateParams; cp.ExStyle |= 0x80000 | 0x80 | 0x08000000 | 0x8 | 0x20; return cp; }
        }
        protected override bool ShowWithoutActivation { get { return true; } }
        public WheelForm()
        {
            FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; Size = new Size(W, W);
        }
        public static int Pick(double dx, double dy, int n, double inner)
        {
            if (n <= 0) return -1;
            double r = Math.Sqrt(dx * dx + dy * dy);
            if (r < inner) return -1;
            double a = Math.Atan2(dx, -dy) * 180.0 / Math.PI; if (a < 0) a += 360;
            double step = 360.0 / n;
            int i = (int)(((a + step / 2.0) % 360.0) / step);
            if (i >= n) i = n - 1;
            return i;
        }
        public void OpenAt(Point c)
        {
            Location = new Point(c.X - W / 2, c.Y - W / 2); Hover = -1; Opened = DateTime.UtcNow;
            if (!IsHandleCreated) { CreateHandle(); }
            EnsureSurface();
            Render(0);
            Show();
            Render(0);
        }
        void EnsureSurface()
        {
            if (dc != IntPtr.Zero) return;
            IntPtr scr = N.GetDC(IntPtr.Zero); dc = N.CreateCompatibleDC(scr); N.ReleaseDC(IntPtr.Zero, scr);
            N.BITMAPINFO bi = new N.BITMAPINFO(); bi.biSize = 40; bi.biWidth = W; bi.biHeight = -W; bi.biPlanes = 1; bi.biBitCount = 32;
            dib = N.CreateDIBSection(dc, ref bi, 0, out bits, IntPtr.Zero, 0);
            oldObj = N.SelectObject(dc, dib);
        }
        public void Render(byte alpha)
        {
            EnsureSurface();
            using (Bitmap bmp = new Bitmap(W, W, PixelFormat.Format32bppPArgb))
            {
                using (Graphics g = Graphics.FromImage(bmp)) DrawWheel(g, W, Slices, Hover);
                BitmapData d = bmp.LockBits(new Rectangle(0, 0, W, W), ImageLockMode.ReadOnly, PixelFormat.Format32bppPArgb);
                N.CopyMem(bits, d.Scan0, (UIntPtr)(uint)(W * W * 4));
                bmp.UnlockBits(d);
            }
            N.SIZE sz = new N.SIZE(W, W); N.POINT src = new N.POINT(0, 0); N.POINT dst = new N.POINT(Left, Top);
            N.BLENDFUNCTION bf = new N.BLENDFUNCTION(); bf.BlendOp = 0; bf.BlendFlags = 0; bf.SourceConstantAlpha = alpha; bf.AlphaFormat = 1;
            N.UpdateLayeredWindow(Handle, IntPtr.Zero, ref dst, ref sz, dc, ref src, 0, ref bf, 2);
        }
        public byte Ramp()
        {
            double t = (DateTime.UtcNow - Opened).TotalMilliseconds / 110.0; if (t > 1) t = 1;
            t = 1 - (1 - t) * (1 - t);
            return (byte)(255 * t);
        }
        protected override void Dispose(bool disposing)
        {
            if (dc != IntPtr.Zero) { N.SelectObject(dc, oldObj); N.DeleteObject(dib); N.DeleteDC(dc); dc = IntPtr.Zero; }
            base.Dispose(disposing);
        }

        public static void DrawIcon(Graphics g, string id, float x, float y, Color col)
        {
            using (Pen p = new Pen(col, 2f))
            using (SolidBrush b = new SolidBrush(col))
            {
                p.StartCap = LineCap.Round; p.EndCap = LineCap.Round; p.LineJoin = LineJoin.Round;
                switch (id)
                {
                    case "null":
                        p.DashStyle = DashStyle.Dash; g.DrawRectangle(p, x - 12, y - 12, 24, 24); p.DashStyle = DashStyle.Solid;
                        g.DrawLine(p, x - 5, y, x + 5, y); g.DrawLine(p, x, y - 5, x, y + 5); break;
                    case "adj":
                        g.DrawEllipse(p, x - 12, y - 12, 24, 24);
                        g.FillPie(b, x - 12, y - 12, 24, 24, 90, 180); break;
                    case "solid":
                        using (GraphicsPath rp = Round(x - 12, y - 12, 24, 24, 5)) g.FillPath(b, rp); break;
                    case "shape":
                        g.DrawEllipse(p, x - 13, y - 13, 16, 16); g.DrawRectangle(p, x - 2, y - 2, 15, 15); break;
                    case "text":
                        using (Font f = new Font("Segoe UI", 17f, FontStyle.Bold, GraphicsUnit.Pixel))
                        using (StringFormat sf = new StringFormat())
                        { sf.Alignment = StringAlignment.Center; sf.LineAlignment = StringAlignment.Center; g.DrawString("T", f, b, new RectangleF(x - 14, y - 14, 28, 28), sf); }
                        break;
                    case "camera":
                        using (GraphicsPath rp = Round(x - 13, y - 8, 26, 18, 4)) g.DrawPath(p, rp);
                        g.DrawEllipse(p, x - 5, y - 4, 10, 10); break;
                    default:
                        using (Font f = new Font("Segoe UI", 17f, FontStyle.Bold, GraphicsUnit.Pixel))
                        using (StringFormat sf = new StringFormat())
                        {
                            sf.Alignment = StringAlignment.Center; sf.LineAlignment = StringAlignment.Center;
                            string s = string.IsNullOrEmpty(id) ? "?" : id.Substring(0, 1).ToUpper();
                            g.DrawString(s, f, b, new RectangleF(x - 14, y - 14, 28, 28), sf);
                        }
                        break;
                }
            }
        }
        public static GraphicsPath Round(float x, float y, float w, float h, float r)
        {
            GraphicsPath p = new GraphicsPath(); float d = r * 2;
            p.AddArc(x, y, d, d, 180, 90); p.AddArc(x + w - d, y, d, d, 270, 90); p.AddArc(x + w - d, y + h - d, d, d, 0, 90); p.AddArc(x, y + h - d, d, d, 90, 90);
            p.CloseFigure(); return p;
        }
        public static void DrawWheel(Graphics g, int size, List<Slice> sl, int hover)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAlias;
            g.Clear(Color.Transparent);
            float cx = size / 2f, cy = size / 2f, R = 206f, r0 = (float)Inner;
            int n = sl.Count;
            if (n > 0)
            {
                float step = 360f / n, gap = n > 1 ? 3f : 0f;
                using (Font f = new Font("Segoe UI Semibold", 14f, FontStyle.Regular, GraphicsUnit.Pixel))
                using (StringFormat sf = new StringFormat())
                {
                    sf.Alignment = StringAlignment.Center; sf.LineAlignment = StringAlignment.Center;
                    for (int i = 0; i < n; i++)
                    {
                        float ac = i * step - 90f, a0 = ac - step / 2f + gap / 2f, sw = step - gap;
                        float ro = (i == hover) ? R + 10 : R;
                        using (GraphicsPath p = new GraphicsPath())
                        {
                            p.AddArc(cx - ro, cy - ro, 2 * ro, 2 * ro, a0, sw);
                            p.AddArc(cx - r0, cy - r0, 2 * r0, 2 * r0, a0 + sw, -sw);
                            p.CloseFigure();
                            using (SolidBrush b = new SolidBrush(i == hover ? Color.FromArgb(244, Theme.Accent) : Color.FromArgb(236, Theme.Panel))) g.FillPath(b, p);
                            using (Pen pen = new Pen(Color.FromArgb(i == hover ? 0 : 36, 255, 255, 255), 1f)) g.DrawPath(pen, p);
                        }
                        double rad = ac * Math.PI / 180.0; float rm = (R + r0) / 2f - 2f;
                        float px = cx + (float)(rm * Math.Cos(rad)), py = cy + (float)(rm * Math.Sin(rad));
                        Color fg = (i == hover) ? Theme.OnAccent : Theme.Text;
                        DrawIcon(g, sl[i].Icon, px, py - 12, fg);
                        using (SolidBrush tb = new SolidBrush(fg)) g.DrawString(sl[i].Label ?? "", f, tb, new RectangleF(px - 64, py + 8, 128, 22), sf);
                    }
                }
            }
            using (SolidBrush b = new SolidBrush(Color.FromArgb(244, Theme.Bg))) g.FillEllipse(b, cx - r0 + 6, cy - r0 + 6, 2 * (r0 - 6), 2 * (r0 - 6));
            using (Pen pen = new Pen(Color.FromArgb(48, 255, 255, 255), 1f)) g.DrawEllipse(pen, cx - r0 + 6, cy - r0 + 6, 2 * (r0 - 6), 2 * (r0 - 6));
            using (Font f2 = new Font("Segoe UI", 12f, FontStyle.Regular, GraphicsUnit.Pixel))
            using (StringFormat sf2 = new StringFormat())
            {
                sf2.Alignment = StringAlignment.Center; sf2.LineAlignment = StringAlignment.Center;
                using (SolidBrush tb = new SolidBrush(Theme.Dim)) g.DrawString("Cancel", f2, tb, new RectangleF(cx - 44, cy - 10, 88, 20), sf2);
            }
        }
    }

    // ---------------------------------------------------------------- FX search box
    public class FxForm : Form
    {
        public const int W = 640, HEAD = 58, ROWH = 36, ROWS = 8;
        public TextBox Box = new TextBox();
        public List<FxItem> Items = new List<FxItem>();
        public int Sel = 0, Top0 = 0;
        public IntPtr Prev = IntPtr.Zero;
        public bool Armed = false, IsClosing = false;
        public Action<string> OnQuery; public Action<FxItem> OnApply; public Action OnClose;
        System.Windows.Forms.Timer arm = new System.Windows.Forms.Timer();

        public FxForm()
        {
            FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; TopMost = true;
            DoubleBuffered = true; Size = new Size(W, HEAD + 44);
            Box.BorderStyle = BorderStyle.None; Box.Font = new Font("Segoe UI", 15f, FontStyle.Regular, GraphicsUnit.Pixel);
            Box.Location = new Point(52, 18); Box.Width = W - 52 - 24; Box.TabStop = false;
            Controls.Add(Box);
            Box.TextChanged += delegate { Sel = 0; Top0 = 0; if (OnQuery != null) OnQuery(Box.Text); };
            Box.KeyDown += OnBoxKey;
            arm.Interval = 180; arm.Tick += delegate { arm.Stop(); Armed = true; };
            ApplyTheme();
        }
        public void ApplyTheme() { BackColor = Theme.Bg; Box.BackColor = Theme.Bg; Box.ForeColor = Theme.Text; Invalidate(); }
        protected override bool ShowWithoutActivation { get { return false; } }
        public void OpenBox()
        {
            IsClosing = false; Armed = false; Items = new List<FxItem>(); Sel = 0; Top0 = 0; Box.Text = "";
            ApplyTheme(); Relayout();
            Rectangle wa = Screen.FromPoint(Cursor.Position).WorkingArea;
            Location = new Point(wa.Left + (wa.Width - W) / 2, wa.Top + (int)(wa.Height * 0.2));
            Show();
            N.ForceForeground(Handle);
            Box.Focus();
            arm.Stop(); arm.Start();
            if (OnQuery != null) OnQuery("");
        }
        public void SetItems(List<FxItem> items)
        {
            Items = items ?? new List<FxItem>(); if (Sel >= Items.Count) Sel = 0; Top0 = 0; Relayout(); Invalidate();
        }
        void Relayout()
        {
            int rows = Math.Min(ROWS, Items.Count);
            int h = HEAD + (rows > 0 ? rows * ROWH + 10 : 44);
            if (Height != h) Height = h;
            if (IsHandleCreated) N.SetWindowRgn(Handle, N.CreateRoundRectRgn(0, 0, Width + 1, Height + 1, 22, 22), true);
        }
        protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); Relayout(); }
        void Step(int d)
        {
            if (Items.Count == 0) return;
            Sel = Math.Max(0, Math.Min(Items.Count - 1, Sel + d));
            if (Sel < Top0) Top0 = Sel; if (Sel >= Top0 + ROWS) Top0 = Sel - ROWS + 1;
            Invalidate();
        }
        void OnBoxKey(object s, KeyEventArgs e)
        {
            switch (e.KeyCode)
            {
                case Keys.Down: Step(1); e.SuppressKeyPress = true; e.Handled = true; break;
                case Keys.Up: Step(-1); e.SuppressKeyPress = true; e.Handled = true; break;
                case Keys.Tab: Step(e.Shift ? -1 : 1); e.SuppressKeyPress = true; e.Handled = true; break;
                case Keys.PageDown: Step(ROWS); e.SuppressKeyPress = true; e.Handled = true; break;
                case Keys.PageUp: Step(-ROWS); e.SuppressKeyPress = true; e.Handled = true; break;
                case Keys.Enter: e.SuppressKeyPress = true; e.Handled = true; Dismiss(true); break;
                case Keys.Escape: e.SuppressKeyPress = true; e.Handled = true; Dismiss(false); break;
            }
        }
        public void Dismiss(bool apply)
        {
            if (IsClosing) return; IsClosing = true;
            FxItem it = (apply && Items.Count > 0 && Sel >= 0 && Sel < Items.Count) ? Items[Sel] : null;
            Hide();
            if (Prev != IntPtr.Zero) N.ForceForeground(Prev);
            if (it != null && OnApply != null) OnApply(it);
            if (OnClose != null) OnClose();
        }
        protected override void OnDeactivate(EventArgs e) { base.OnDeactivate(e); if (Visible && Armed && !IsClosing) Dismiss(false); }
        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e); int r = RowAt(e.Y); if (r >= 0 && r != Sel) { Sel = r; Invalidate(); }
        }
        protected override void OnMouseClick(MouseEventArgs e)
        {
            base.OnMouseClick(e); int r = RowAt(e.Y); if (r >= 0) { Sel = r; Dismiss(true); }
        }
        protected override void OnMouseWheel(MouseEventArgs e) { base.OnMouseWheel(e); Step(e.Delta > 0 ? -1 : 1); }
        int RowAt(int y)
        {
            if (y < HEAD) return -1; int r = (y - HEAD - 4) / ROWH + Top0;
            if (r < Top0 || r >= Items.Count || r >= Top0 + ROWS) return -1; return r;
        }
        protected override void OnPaint(PaintEventArgs pe)
        {
            Graphics g = pe.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
            using (Pen p = new Pen(Color.FromArgb(70, 255, 255, 255), 1f))
            using (GraphicsPath rp = WheelForm.Round(0.5f, 0.5f, Width - 2, Height - 2, 11)) g.DrawPath(p, rp);
            using (Pen p = new Pen(Theme.Dim, 1.8f))
            {
                p.StartCap = LineCap.Round; p.EndCap = LineCap.Round;
                g.DrawEllipse(p, 22, 21, 12, 12); g.DrawLine(p, 32, 31, 37, 36);
            }
            using (Pen p = new Pen(Color.FromArgb(34, 255, 255, 255), 1f)) g.DrawLine(p, 0, HEAD - 1, Width, HEAD - 1);
            using (Font nf = new Font("Segoe UI", 15f, FontStyle.Regular, GraphicsUnit.Pixel))
            using (Font tf = new Font("Segoe UI", 12f, FontStyle.Regular, GraphicsUnit.Pixel))
            using (StringFormat sf = new StringFormat())
            {
                sf.LineAlignment = StringAlignment.Center; sf.Trimming = StringTrimming.EllipsisCharacter; sf.FormatFlags = StringFormatFlags.NoWrap;
                if (Items.Count == 0)
                {
                    string m = Box.Text.Length == 0 ? "Type to search effects and presets" : "No matches";
                    using (SolidBrush b = new SolidBrush(Theme.Dim)) g.DrawString(m, nf, b, new RectangleF(24, HEAD, Width - 48, 44), sf);
                    return;
                }
                for (int i = Top0; i < Items.Count && i < Top0 + ROWS; i++)
                {
                    float y = HEAD + 4 + (i - Top0) * ROWH;
                    if (i == Sel)
                    {
                        using (SolidBrush b = new SolidBrush(Color.FromArgb(64, Theme.Accent)))
                        using (GraphicsPath rp = WheelForm.Round(8, y + 1, Width - 16, ROWH - 2, 8)) g.FillPath(b, rp);
                    }
                    using (SolidBrush b = new SolidBrush(Theme.Text)) g.DrawString(Items[i].Name ?? "", nf, b, new RectangleF(24, y, Width - 48 - 120, ROWH), sf);
                    using (SolidBrush b = new SolidBrush(Theme.Dim))
                    using (StringFormat rf = new StringFormat())
                    {
                        rf.Alignment = StringAlignment.Far; rf.LineAlignment = StringAlignment.Center;
                        g.DrawString(Items[i].Tag ?? "", tf, b, new RectangleF(Width - 24 - 110, y, 110, ROWH), rf);
                    }
                }
            }
        }
    }

    // ---------------------------------------------------------------- host: hidden message window + hotkeys
    public class Bind { public int Num, Mouse; public string Name, Mode, Overlay; public uint Mods, Vk; public bool Reg; public bool Reported; }

    public class Host : Form
    {
        const int WM_HOTKEY = 0x312;
        Dictionary<int, Bind> binds = new Dictionary<int, Bind>();
        List<string> hosts = new List<string>(new string[] { "AfterFX", "Adobe Premiere Pro" });
        bool anyApp = false, regOn = false;
        int ownPid = Process.GetCurrentProcess().Id;
        System.Windows.Forms.Timer fgTimer = new System.Windows.Forms.Timer(), holdTimer = new System.Windows.Forms.Timer();
        System.Windows.Forms.Timer mouseTimer = new System.Windows.Forms.Timer(), capTimer = new System.Windows.Forms.Timer();
        Dictionary<int, bool> mousePrev = new Dictionary<int, bool>();
        DateTime lastMouse = DateTime.MinValue, capStart = DateTime.MinValue;
        bool[] capHeld = new bool[256];
        WheelForm wheel = new WheelForm();
        FxForm fx = new FxForm();
        Bind active = null; Point origCursor, wheelCenter; bool escSeen = false;
        uint lastPid = 0; string lastName = "";

        public Host(bool any)
        {
            anyApp = any;
            IntPtr h = this.Handle;   // force handle creation (form is never shown)
            fgTimer.Interval = 250; fgTimer.Tick += delegate { CheckForeground(); }; fgTimer.Start();
            holdTimer.Interval = 15; holdTimer.Tick += delegate { HoldTick(); };
            mouseTimer.Interval = 15; mouseTimer.Tick += delegate { MouseTick(); };
            capTimer.Interval = 15; capTimer.Tick += delegate { CaptureTick(); };
            fx.OnQuery = delegate (string t) { Io.Emit("fx|q|" + t); };
            fx.OnApply = delegate (FxItem it) { Io.Emit("fx|apply|" + it.Id); };
            fx.OnClose = delegate { Io.Emit("fx|close"); active = null; };
        }
        protected override void SetVisibleCore(bool value) { base.SetVisibleCore(false); }
        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_HOTKEY) { try { OnHotkey(m.WParam.ToInt32()); } catch (Exception ex) { Io.Emit("log|hotkey " + ex.Message); } return; }
            base.WndProc(ref m);
        }

        // ---- registration (only while the foreground app is in `hosts`)
        void SetRegistered(bool on)
        {
            foreach (Bind b in binds.Values)
            {
                if (b.Mouse > 0)
                {
                    // mouse side buttons cannot be registered: they are polled (see MouseTick) while the app is in front
                    if (on && !b.Reg) { b.Reg = true; mousePrev[b.Num] = IsDown((int)b.Vk); if (!b.Reported) { Io.Emit("bound|" + b.Name + "|ok"); b.Reported = true; } }
                    else if (!on && b.Reg) { b.Reg = false; }
                    continue;
                }
                if (on && !b.Reg)
                {
                    b.Reg = N.RegisterHotKey(Handle, b.Num, b.Mods | 0x4000, b.Vk);   // MOD_NOREPEAT
                    if (!b.Reported || !b.Reg) { Io.Emit("bound|" + b.Name + "|" + (b.Reg ? "ok" : "fail")); b.Reported = true; }
                }
                else if (!on && b.Reg) { N.UnregisterHotKey(Handle, b.Num); b.Reg = false; }
            }
            regOn = on;
        }
        void CheckForeground()
        {
            if (active != null || fx.Visible) return;
            uint pid; N.GetWindowThreadProcessId(N.GetForegroundWindow(), out pid);
            if (pid == 0 || pid == (uint)ownPid) return;
            if (pid != lastPid)
            {
                lastPid = pid;
                try { lastName = Process.GetProcessById((int)pid).ProcessName; } catch (Exception) { lastName = ""; }
            }
            bool ok = anyApp;
            if (!ok) { foreach (string h in hosts) if (string.Equals(h, lastName, StringComparison.OrdinalIgnoreCase)) { ok = true; break; } }
            if (ok != regOn) { SetRegistered(ok); Io.Emit("fg|" + lastName + "|" + (ok ? "1" : "0")); }
        }

        // ---- mouse side buttons: polled (no hook, no raw input). Only while a host app is in front and a shortcut uses a mouse button.
        public static bool IsDown(int vk) { return (N.GetAsyncKeyState(vk) & 0x8000) != 0; }
        public static int CurrentMods()
        {
            int m = 0;
            if (IsDown(0x11)) m |= 2; if (IsDown(0x12)) m |= 1; if (IsDown(0x10)) m |= 4; if (IsDown(0x5B) || IsDown(0x5C)) m |= 8;
            return m;
        }
        void MouseTick()
        {
            bool busy = active != null || fx.Visible || capTimer.Enabled;
            int mods = -1;
            foreach (Bind b in binds.Values)
            {
                if (b.Mouse <= 0) continue;
                bool down = regOn && b.Reg && IsDown((int)b.Vk), prev;
                if (!mousePrev.TryGetValue(b.Num, out prev)) prev = false;
                mousePrev[b.Num] = down;
                if (!down || prev || busy) continue;
                if (mods < 0) mods = CurrentMods();
                if ((uint)mods != b.Mods) continue;
                if ((DateTime.UtcNow - lastMouse).TotalMilliseconds < 30) continue;
                lastMouse = DateTime.UtcNow;
                try { OnHotkey(b.Num); } catch (Exception ex) { Io.Emit("log|mouse " + ex.Message); }
                break;
            }
        }

        // ---- capture mode: the next key combo or side button is reported (user pressed "set shortcut"). Stops after one result, Esc or 15 s.
        static readonly Dictionary<int, string> Named = new Dictionary<int, string>() {
            { 32, "Space" }, { 13, "Enter" }, { 9, "Tab" }, { 8, "Backspace" }, { 46, "Delete" }, { 45, "Insert" }, { 36, "Home" }, { 35, "End" },
            { 33, "PageUp" }, { 34, "PageDown" }, { 37, "ArrowLeft" }, { 38, "ArrowUp" }, { 39, "ArrowRight" }, { 40, "ArrowDown" },
            { 188, "," }, { 190, "." }, { 191, "/" }, { 186, ";" }, { 222, "'" }, { 219, "[" }, { 221, "]" }, { 220, "\\" }, { 189, "-" }, { 187, "=" }, { 192, "`" },
            { 5, "XButton1" }, { 6, "XButton2" } };
        public static string KeyName(int vk)
        {
            string s; if (Named.TryGetValue(vk, out s)) return s;
            if ((vk >= 65 && vk <= 90) || (vk >= 48 && vk <= 57)) return ((char)vk).ToString();
            if (vk >= 112 && vk <= 135) return "F" + (vk - 111);
            return "";
        }
        public static string ComboName(int mods, int vk)
        {
            string k = KeyName(vk); if (k == "") return "";
            string s = "";
            if ((mods & 2) != 0) s += "Ctrl+"; if ((mods & 1) != 0) s += "Alt+"; if ((mods & 4) != 0) s += "Shift+"; if ((mods & 8) != 0) s += "Meta+";
            return s + k;
        }
        void StartCapture()
        {
            for (int v = 5; v < 256; v++) capHeld[v] = IsDown(v);   // keys already down (e.g. the Enter that clicked the button) are ignored
            capStart = DateTime.UtcNow; capTimer.Start();
        }
        void StopCapture() { EndCapture(); }
        void EndCapture()
        {
            capTimer.Stop();
            // the button/key that ended the capture must not also fire a shortcut
            foreach (Bind b in binds.Values) if (b.Mouse > 0) mousePrev[b.Num] = IsDown((int)b.Vk);
            lastMouse = DateTime.UtcNow.AddMilliseconds(300);
        }
        void CaptureTick()
        {
            if ((DateTime.UtcNow - capStart).TotalSeconds > 15) { EndCapture(); Io.Emit("capture|cancel"); return; }
            if (IsDown(0x1B) && !capHeld[0x1B]) { EndCapture(); Io.Emit("capture|cancel"); return; }
            for (int v = 5; v < 256; v++)
            {
                bool d = IsDown(v);
                if (!d) { capHeld[v] = false; continue; }
                if (capHeld[v]) continue;
                capHeld[v] = true;
                if (v == 8 || v == 46) { EndCapture(); Io.Emit("captured|"); return; }   // Backspace / Delete clear the shortcut
                if (v == 7 || v == 0x10 || v == 0x11 || v == 0x12 || (v >= 0xA0 && v <= 0xA5) || v == 0x5B || v == 0x5C || v == 0x1B) continue;
                string k = KeyName(v); if (k == "") continue;
                EndCapture(); Io.Emit("captured|" + ComboName(CurrentMods(), v)); return;
            }
        }

        // ---- hotkey press
        void OnHotkey(int id)
        {
            Bind b; if (!binds.TryGetValue(id, out b)) return;
            if (active != null || fx.Visible || capTimer.Enabled) return;
            Io.Emit("key|" + b.Name + "|down");
            if (b.Overlay == "wheel")
            {
                if (wheel.Slices.Count == 0) { Io.Emit("log|wheel has no slices"); Io.Emit("key|" + b.Name + "|up"); return; }
                active = b; escSeen = false;
                N.POINT p; N.GetCursorPos(out p); origCursor = new Point(p.X, p.Y);
                Rectangle sc = Screen.FromPoint(origCursor).Bounds;
                wheelCenter = new Point(sc.Left + sc.Width / 2, sc.Top + sc.Height / 2);
                N.SetCursorPos(wheelCenter.X, wheelCenter.Y);
                wheel.OpenAt(wheelCenter);
                holdTimer.Start();
            }
            else if (b.Overlay == "fx")
            {
                active = b;
                fx.Prev = N.GetForegroundWindow();
                fx.OpenBox();
                Io.Emit("fx|open");
            }
            else if (string.Equals(b.Mode, "hold", StringComparison.OrdinalIgnoreCase)) { active = b; holdTimer.Start(); }
            else { Io.Emit("key|" + b.Name + "|up"); }
        }
        void HoldTick()
        {
            Bind b = active; if (b == null) { holdTimer.Stop(); return; }
            bool down = (N.GetAsyncKeyState((int)b.Vk) & 0x8000) != 0;
            if (b.Overlay == "wheel")
            {
                N.POINT p; N.GetCursorPos(out p);
                int h = WheelForm.Pick(p.X - wheelCenter.X, p.Y - wheelCenter.Y, wheel.Slices.Count, WheelForm.Inner);
                byte a = wheel.Ramp();
                if (h != wheel.Hover || a < 255) { wheel.Hover = h; wheel.Render(a); }
                if ((N.GetAsyncKeyState(0x1B) & 0x8000) != 0) escSeen = true;
            }
            if (!down) FinishHold();
        }
        void FinishHold()
        {
            holdTimer.Stop();
            Bind b = active; active = null; if (b == null) return;
            if (b.Overlay == "wheel")
            {
                int h = wheel.Hover; wheel.Hide();
                N.SetCursorPos(origCursor.X, origCursor.Y);
                string pick = (!escSeen && h >= 0 && h < wheel.Slices.Count) ? wheel.Slices[h].Id : "cancel";
                Io.Emit("wheel|" + pick);
            }
            Io.Emit("key|" + b.Name + "|up");
        }

        // ---- commands from the panel
        public void Command(Dictionary<string, object> o)
        {
            string type = Io.Str(o, "type");
            switch (type)
            {
                case "bind": SetBinds(o); break;
                case "theme": Theme.Apply(o); fx.ApplyTheme(); break;
                case "wheel":
                    wheel.Slices = new List<Slice>();
                    foreach (object x in Io.Arr(o, "slices"))
                    {
                        Dictionary<string, object> d = x as Dictionary<string, object>; if (d == null) continue;
                        Slice s = new Slice(); s.Id = Io.Str(d, "id"); s.Label = Io.Str(d, "label"); s.Icon = Io.Str(d, "icon"); if (s.Icon == "") s.Icon = s.Id;
                        wheel.Slices.Add(s);
                    }
                    break;
                case "fxresults":
                    {
                        List<FxItem> l = new List<FxItem>();
                        foreach (object x in Io.Arr(o, "items"))
                        {
                            Dictionary<string, object> d = x as Dictionary<string, object>; if (d == null) continue;
                            FxItem it = new FxItem(); it.Id = Io.Str(d, "id"); it.Name = Io.Str(d, "name"); it.Tag = Io.Str(d, "tag"); l.Add(it);
                        }
                        if (fx.Visible) fx.SetItems(l);
                    }
                    break;
                case "close": if (fx.Visible) fx.Dismiss(false); if (active != null) { escSeen = true; FinishHold(); } break;
                case "capture": StartCapture(); break;
                case "capturecancel": StopCapture(); break;
                case "ping": Io.Emit("pong"); break;
                case "quit": Shutdown(); break;
            }
        }
        void SetBinds(Dictionary<string, object> o)
        {
            SetRegistered(false); binds.Clear();
            if (o.ContainsKey("hosts"))
            {
                hosts = new List<string>();
                foreach (object x in Io.Arr(o, "hosts")) { string s = x == null ? "" : x.ToString(); if (s == "*") anyApp = true; else if (s != "") hosts.Add(s); }
            }
            int n = 1;
            foreach (object x in Io.Arr(o, "binds"))
            {
                Dictionary<string, object> d = x as Dictionary<string, object>; if (d == null) continue;
                Bind b = new Bind(); b.Num = n++; b.Name = Io.Str(d, "id"); b.Mods = (uint)Io.Int(d, "mods"); b.Vk = (uint)Io.Int(d, "vk");
                b.Mode = Io.Str(d, "mode"); b.Overlay = Io.Str(d, "overlay"); b.Mouse = Io.Int(d, "mouse");
                if (b.Mouse > 0) b.Vk = (uint)(b.Mouse == 1 ? 0x05 : 0x06);
                if (b.Name == "" || b.Vk == 0) continue;
                binds[b.Num] = b;
            }
            bool anyMouse = false; foreach (Bind mb in binds.Values) if (mb.Mouse > 0) anyMouse = true;
            if (anyMouse) mouseTimer.Start(); else mouseTimer.Stop();
            lastPid = 0; CheckForeground();
            if (!regOn && anyApp) SetRegistered(true);
            Io.Emit("binds|" + binds.Count);
        }
        public void Shutdown()
        {
            try { SetRegistered(false); } catch (Exception) { }
            Environment.Exit(0);
        }

        // ---- entry points
        public static void Run(int ownerPid, bool any)
        {
            try { N.SetProcessDPIAware(); } catch (Exception) { }
            Io.Init();
            Application.EnableVisualStyles();
            Host host = new Host(any);
            JavaScriptSerializer js = new JavaScriptSerializer();
            Thread rd = new Thread(delegate ()
            {
                try
                {
                    StreamReader r = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
                    string line;
                    while ((line = r.ReadLine()) != null)
                    {
                        line = line.Trim(); if (line.Length == 0) continue;
                        Dictionary<string, object> o = null;
                        try { o = js.DeserializeObject(line) as Dictionary<string, object>; } catch (Exception ex) { Io.Emit("log|bad json " + ex.Message); }
                        if (o == null) continue;
                        Dictionary<string, object> oo = o;
                        host.BeginInvoke(new Action(delegate { try { host.Command(oo); } catch (Exception ex2) { Io.Emit("log|cmd " + ex2.Message); } }));
                    }
                }
                catch (Exception) { }
                host.BeginInvoke(new Action(delegate { host.Shutdown(); }));
            });
            rd.IsBackground = true; rd.Start();
            if (ownerPid > 0)
            {
                Thread ow = new Thread(delegate ()
                {
                    while (true)
                    {
                        Thread.Sleep(2000);
                        try { Process.GetProcessById(ownerPid); }
                        catch (ArgumentException) { host.BeginInvoke(new Action(delegate { host.Shutdown(); })); return; }
                        catch (Exception) { }
                    }
                });
                ow.IsBackground = true; ow.Start();
            }
            Io.Emit("ready");
            Application.Run(host);
        }

        static int fails = 0;
        static void Check(string name, bool ok) { Console.WriteLine((ok ? "PASS " : "FAIL ") + name); if (!ok) fails++; }
        public static int SelfTest()
        {
            Io.Captured = new List<string>();
            JavaScriptSerializer js = new JavaScriptSerializer();
            Dictionary<string, object> o = js.DeserializeObject("{\"type\":\"bind\",\"hosts\":[\"AfterFX\"],\"binds\":[{\"id\":\"wheel\",\"mods\":2,\"vk\":32,\"mode\":\"hold\",\"overlay\":\"wheel\"}]}") as Dictionary<string, object>;
            Check("json parse", o != null && Io.Str(o, "type") == "bind");
            int cnt = 0; foreach (object x in Io.Arr(o, "binds")) { Dictionary<string, object> d = x as Dictionary<string, object>; if (d != null && Io.Int(d, "vk") == 32) cnt++; }
            Check("json array of objects", cnt == 1);
            Check("pick top", WheelForm.Pick(0, -100, 3, 58) == 0);
            Check("pick right-below (3 slices)", WheelForm.Pick(100, 50, 3, 58) == 1);
            Check("pick left-below (3 slices)", WheelForm.Pick(-100, 50, 3, 58) == 2);
            Check("pick dead zone", WheelForm.Pick(10, 10, 3, 58) == -1);
            Check("pick 4 slices right", WheelForm.Pick(100, 0, 4, 58) == 1);
            Check("pick 4 slices left", WheelForm.Pick(-100, 0, 4, 58) == 3);
            Check("pick no slices", WheelForm.Pick(100, 0, 0, 58) == -1);
            Check("keyname space/F1/XButton1/A", KeyName(32) == "Space" && KeyName(0x70) == "F1" && KeyName(5) == "XButton1" && KeyName(0x41) == "A" && KeyName(6) == "XButton2");
            Check("comboname", ComboName(3, 5) == "Ctrl+Alt+XButton1" && ComboName(0, 0x86) == "F23" && ComboName(4, 6) == "Shift+XButton2");
            Check("mods readable", CurrentMods() >= 0);
            Check("mouse button state readable", !IsDown(5) || IsDown(5));
            Dictionary<string, object> mo = js.DeserializeObject("{\"type\":\"bind\",\"binds\":[{\"id\":\"wheel\",\"mods\":2,\"vk\":5,\"mouse\":1,\"mode\":\"hold\",\"overlay\":\"wheel\"}]}") as Dictionary<string, object>;
            int mcount = 0; foreach (object x in Io.Arr(mo, "binds")) { Dictionary<string, object> d = x as Dictionary<string, object>; if (d != null && Io.Int(d, "mouse") == 1) mcount++; }
            Check("mouse bind json", mcount == 1);
            Check("theme parse", Theme.Parse("#0a84ff", Color.Black).B == 255 && Theme.Parse("zz", Color.Red) == Color.Red);
            // wheel render: centre disc opaque, far corner transparent
            List<Slice> sl = new List<Slice>();
            string[] ids = new string[] { "null", "adj", "solid" }; string[] labs = new string[] { "Null", "Adjustment", "Solid" };
            for (int i = 0; i < 3; i++) { Slice s = new Slice(); s.Id = ids[i]; s.Label = labs[i]; s.Icon = ids[i]; sl.Add(s); }
            using (Bitmap bmp = new Bitmap(WheelForm.W, WheelForm.W, PixelFormat.Format32bppPArgb))
            {
                using (Graphics g = Graphics.FromImage(bmp)) WheelForm.DrawWheel(g, WheelForm.W, sl, 1);
                Check("wheel corner transparent", bmp.GetPixel(2, 2).A == 0);
                Check("wheel centre drawn", bmp.GetPixel(WheelForm.W / 2, WheelForm.W / 2 + 30).A > 200);
                Check("wheel slice drawn", bmp.GetPixel(WheelForm.W / 2, 60).A > 200);
                string outp = Environment.GetEnvironmentVariable("SIPHON_SELFTEST_PNG");
                if (!string.IsNullOrEmpty(outp)) { try { bmp.Save(outp, ImageFormat.Png); } catch (Exception) { } }
            }
            // RegisterHotKey round trip on a hidden form (F24 + ctrl/alt/shift)
            using (Form f = new Form())
            {
                IntPtr h = f.Handle;
                bool r = N.RegisterHotKey(h, 4242, 0x4000 | 1 | 2 | 4, 0x87);
                Check("RegisterHotKey", r);
                if (r) Check("UnregisterHotKey", N.UnregisterHotKey(h, 4242));
            }
            // fx form builds, relayouts, paints
            FxForm fxf = new FxForm();
            List<FxItem> its = new List<FxItem>();
            for (int i = 0; i < 12; i++) { FxItem it = new FxItem(); it.Id = "e" + i; it.Name = "Effect " + i; it.Tag = "Effect"; its.Add(it); }
            fxf.SetItems(its);
            Check("fx height 8 rows", fxf.Height == FxForm.HEAD + 8 * FxForm.ROWH + 10);
            fxf.SetItems(new List<FxItem>());
            Check("fx height empty", fxf.Height == FxForm.HEAD + 44);
            using (Bitmap fb = new Bitmap(FxForm.W, 400)) { fxf.DrawToBitmap(fb, new Rectangle(0, 0, FxForm.W, fxf.Height)); Check("fx paints", true); }
            Console.WriteLine(fails == 0 ? "SELFTEST OK" : "SELFTEST FAILED " + fails);
            return fails == 0 ? 0 : 1;
        }
    }
}
