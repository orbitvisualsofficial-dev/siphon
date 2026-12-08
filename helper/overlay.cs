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
        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] public static extern int GetWindowLong(IntPtr h, int i);
        [DllImport("user32.dll", EntryPoint = "SetWindowLongW")] public static extern int SetWindowLong(IntPtr h, int i, int v);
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

    public class Slice { public string Id, Label, Icon, Layout = ""; public bool Act = false; public List<Slice> Leaves = null; public DateTime AnimT0 = DateTime.MinValue; public double AnimDA = 0, AnimDX = 0, AnimDY = 0; }
    public class FxItem { public string Id, Name, Tag; }

    // ---------------------------------------------------------------- wheel (layered, per-pixel alpha, click-through)
    public class WheelForm : Form
    {
        public const int W = 700;
        public const double Inner = 52, Ring = 150, LIn = 164, LOut = 272;
        // grid / list popup: tiles TILE x TILE with GAP between, PAD inside the box, the box sits GAPOUT clear of the slice
        public const float TILE = 44f, GAP = 6f, PAD = 8f, LISTW = 156f, LISTH = 40f, GAPOUT = 12f;
        public class PopGeom { public RectangleF Box; public RectangleF[] Tiles; }
        public List<Slice> Slices = new List<Slice>();
        public int Hover = -1, Active = -1, Leaf = -1;
        public bool OnParent = false;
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
        public static bool HasLeaves(List<Slice> sl, int i)
        {
            return i >= 0 && i < sl.Count && sl[i].Leaves != null && sl[i].Leaves.Count > 0;
        }
        public static double LeafStep(int m) { return Math.Min(30.0, 168.0 / Math.Max(1, m)); }
        // angle (degrees clockwise from the top) of leaf j of slice i. Leaves in the lower half run right to left so they read left to right.
        public static double LeafAngle(int n, int i, int m, int j)
        {
            double aTop = i * (360.0 / n), sign = (aTop > 90.0 && aTop < 270.0) ? -1.0 : 1.0;
            return aTop + sign * (j - (m - 1) / 2.0) * LeafStep(m);
        }
        public static bool IsPopup(Slice s) { return s != null && (s.Layout == "grid" || s.Layout == "list"); }
        // Popup of slice i (grid: 3 columns, a short last row shares the width; list: one column), relative to the wheel centre.
        // The box is placed straight out from the slice on its dominant side (left / right / above / below), centred on the slice,
        // its nearest point exactly GAPOUT outside the hovered slice, clamped inside the window.
        public static PopGeom Popup(int n, int i, Slice s)
        {
            int m = s.Leaves.Count; bool list = s.Layout == "list";
            int cols = list ? 1 : 3, rows = (m + cols - 1) / cols;
            float cw = list ? LISTW : 3 * TILE + 2 * GAP, th = list ? LISTH : TILE;
            float bw = cw + 2 * PAD, bh = rows * th + (rows - 1) * GAP + 2 * PAD;
            double ac = (i * (360.0 / n) - 90.0) * Math.PI / 180.0, c = Math.Cos(ac), sn = Math.Sin(ac);
            double rr = Ring + 8.0 + GAPOUT, lim = W / 2.0 - 6.0, bx, by;
            if (Math.Abs(c) >= Math.Abs(sn))
            {
                double yc = Math.Max(-(lim - bh / 2), Math.Min(lim - bh / 2, Ring * sn)), y0 = yc - bh / 2, y1 = yc + bh / 2;
                double ny = (y0 <= 0 && y1 >= 0) ? 0 : Math.Min(Math.Abs(y0), Math.Abs(y1));
                double x0 = Math.Sqrt(Math.Max(0, rr * rr - ny * ny));
                bx = c >= 0 ? x0 : -x0 - bw; by = y0;
            }
            else
            {
                double xc = Math.Max(-(lim - bw / 2), Math.Min(lim - bw / 2, Ring * c)), x0 = xc - bw / 2, x1 = xc + bw / 2;
                double nx = (x0 <= 0 && x1 >= 0) ? 0 : Math.Min(Math.Abs(x0), Math.Abs(x1));
                double y0 = Math.Sqrt(Math.Max(0, rr * rr - nx * nx));
                by = sn >= 0 ? y0 : -y0 - bh; bx = x0;
            }
            bx = Math.Round(bx); by = Math.Round(by);
            PopGeom g = new PopGeom(); g.Box = new RectangleF((float)bx, (float)by, bw, bh); g.Tiles = new RectangleF[m];
            for (int k = 0; k < m; k++)
            {
                int row = k / cols, col = k % cols, rc = Math.Min(cols, m - row * cols);
                float w = (cw - (rc - 1) * GAP) / rc;
                g.Tiles[k] = new RectangleF((float)bx + PAD + col * (w + GAP), (float)by + PAD + row * (th + GAP), w, th);
            }
            return g;
        }
        public static bool InPopupBox(List<Slice> sl, int active, double dx, double dy)
        {
            if (!HasLeaves(sl, active) || !IsPopup(sl[active])) return false;
            RectangleF b = Popup(sl.Count, active, sl[active]).Box; b.Inflate(8f, 8f);
            return b.Contains((float)dx, (float)dy);
        }
        public static int LeafAt(List<Slice> sl, int active, double dx, double dy)
        {
            if (!HasLeaves(sl, active)) return -1;
            int n = sl.Count, m = sl[active].Leaves.Count;
            if (IsPopup(sl[active]))
            {
                PopGeom pg = Popup(n, active, sl[active]);
                for (int k = 0; k < m; k++)
                {
                    RectangleF t = pg.Tiles[k]; t.Inflate(GAP / 2f, GAP / 2f);   // the gaps belong to the tiles: no dead strips
                    if (t.Contains((float)dx, (float)dy)) return k;
                }
                return -1;
            }
            double r = Math.Sqrt(dx * dx + dy * dy);
            if (r < LIn || r > LOut + 8) return -1;
            double a = Math.Atan2(dx, -dy) * 180.0 / Math.PI; if (a < 0) a += 360;
            double ls = LeafStep(m);
            for (int j = 0; j < m; j++)
            {
                double d = Math.Abs(a - LeafAngle(n, active, m, j)) % 360.0; if (d > 180) d = 360 - d;
                if (d <= ls / 2.0) return j;
            }
            return -1;
        }
        // Updates Hover/Active/Leaf for a pointer offset from the centre. Returns true when anything changed.
        public bool Track(double dx, double dy)
        {
            int h0 = Hover, a0 = Active, l0 = Leaf; bool p0 = OnParent;
            int n = Slices.Count; Leaf = -1; OnParent = false;
            double r = Math.Sqrt(dx * dx + dy * dy);
            if (n == 0 || r < Inner) { Hover = -1; Active = -1; }
            else
            {
                int p = Pick(dx, dy, n, Inner);
                if (r < LIn) { Hover = p; Active = HasLeaves(Slices, p) ? p : -1; OnParent = true; }
                else
                {
                    int lf = (Active >= 0) ? LeafAt(Slices, Active, dx, dy) : -1;
                    if (lf >= 0) { Leaf = lf; Hover = Active; }
                    else if (Active >= 0 && (p == Active || InPopupBox(Slices, Active, dx, dy))) { Hover = Active; }
                    else if (!HasLeaves(Slices, p)) { Hover = p; Active = -1; OnParent = true; }
                    else { Hover = -1; }
                }
            }
            if (Active != a0 && Active >= 0) ActiveSince = DateTime.UtcNow;   // the second ring / popup eases in again
            return h0 != Hover || a0 != Active || l0 != Leaf || p0 != OnParent;
        }
        public DateTime ActiveSince = DateTime.MinValue;
        public bool FadingOut = false; public DateTime CloseT0 = DateTime.MinValue;
        double LeafProgress() { return ActiveSince == DateTime.MinValue ? 1.0 : Ease((DateTime.UtcNow - ActiveSince).TotalMilliseconds / 150.0); }
        // true while anything on the wheel is still moving (opening, ring easing in, a swap in progress)
        public bool Animating()
        {
            if (!FadingOut && (DateTime.UtcNow - Opened).TotalMilliseconds < 140) return true;
            if (Active >= 0 && LeafProgress() < 1.0) return true;
            foreach (Slice s in Slices)
            {
                if (Rem(s) > 0) return true;
                if (s.Leaves != null) foreach (Slice l in s.Leaves) if (Rem(l) > 0) return true;
            }
            return false;
        }
        public void BeginClose() { FadingOut = true; CloseT0 = DateTime.UtcNow; }
        // one fade-out frame; false once the wheel is gone
        public bool StepClose()
        {
            if (!FadingOut) return false;
            double t = (DateTime.UtcNow - CloseT0).TotalMilliseconds / 120.0;
            if (t >= 1.0) { FadingOut = false; Hide(); return false; }
            Render((byte)(255 * (1.0 - Ease(t)))); return true;
        }
        // what a release means right now: "" = cancel, "id" = slice, "id:leaf" = leaf
        public string Result()
        {
            if (Leaf >= 0 && HasLeaves(Slices, Active)) return Slices[Active].Id + ":" + Slices[Active].Leaves[Leaf].Id;
            if (Hover >= 0 && Hover < Slices.Count && OnParent)
            {
                Slice s = Slices[Hover];
                if (s.Leaves == null || s.Leaves.Count == 0 || s.Act) return s.Id;
            }
            return "";
        }
        // ---- pinned mode: the wheel stays open and takes the mouse. Click an option = run it, drag an option onto another = swap their places.
        public bool Pinned = false;
        public static bool ShowPinned = false;
        public Action<string> OnPick; public Action OnArranged;
        bool down = false, dragging = false, changed = false; int dragSlice = -1, dragLeaf = -1; double downX, downY;
        public void SetPinned(bool on)
        {
            Pinned = on; ShowPinned = on; down = false; dragging = false;
            if (!IsHandleCreated) return;
            int ex = N.GetWindowLong(Handle, -20);
            N.SetWindowLong(Handle, -20, on ? (ex & ~0x20) : (ex | 0x20));   // WS_EX_TRANSPARENT off while pinned
        }
        void Redraw() { if (Visible) Render(255); }
        // is the pointer (offset from the centre) on something that belongs to the wheel? (a click elsewhere closes a pinned wheel)
        public bool HitsWheel(double dx, double dy)
        {
            double r = Math.Sqrt(dx * dx + dy * dy);
            if (r <= Ring + 12) return true;
            return Active >= 0 && (LeafAt(Slices, Active, dx, dy) >= 0 || InPopupBox(Slices, Active, dx, dy));
        }
        public void Press(double dx, double dy)
        {
            if (!Pinned) return;
            Track(dx, dy); down = true; dragging = false; changed = false; downX = dx; downY = dy;
            dragLeaf = Leaf >= 0 ? Leaf : -1;
            dragSlice = (dragLeaf < 0 && OnParent && Hover >= 0) ? Hover : -1;
            Redraw();
        }
        public void PointerMove(double dx, double dy)
        {
            if (!Pinned) return;
            if (down)
            {
                if (!dragging && (Math.Abs(dx - downX) > 6 || Math.Abs(dy - downY) > 6) && (dragSlice >= 0 || dragLeaf >= 0)) dragging = true;
                if (dragging)
                {
                    int n = Slices.Count;
                    if (dragSlice >= 0)
                    {
                        int t = Math.Sqrt(dx * dx + dy * dy) >= Inner ? Pick(dx, dy, n, Inner) : -1;
                        if (t >= 0 && t != dragSlice)
                        {
                            Slice tmp = Slices[t]; double dA = (dragSlice - t) * (360.0 / n); while (dA > 180) dA -= 360; while (dA < -180) dA += 360;
                            DateTime nw = DateTime.UtcNow; Slices[dragSlice].AnimDA = dA; Slices[dragSlice].AnimT0 = nw; tmp.AnimDA = -dA; tmp.AnimT0 = nw;
                            Slices[t] = Slices[dragSlice]; Slices[dragSlice] = tmp; dragSlice = t; changed = true;
                        }
                        Hover = dragSlice; Active = -1; Leaf = -1; OnParent = true;
                    }
                    else if (Active >= 0)
                    {
                        int t = LeafAt(Slices, Active, dx, dy);
                        if (t >= 0 && t != dragLeaf)
                        {
                            Slice par = Slices[Active]; Slice A = par.Leaves[dragLeaf], B = par.Leaves[t]; DateTime nw = DateTime.UtcNow;
                            if (IsPopup(par))
                            {
                                PopGeom pg = Popup(n, Active, par);
                                A.AnimDX = pg.Tiles[dragLeaf].X - pg.Tiles[t].X; A.AnimDY = pg.Tiles[dragLeaf].Y - pg.Tiles[t].Y; B.AnimDX = -A.AnimDX; B.AnimDY = -A.AnimDY;
                            }
                            else { int m = par.Leaves.Count; A.AnimDA = LeafAngle(n, Active, m, dragLeaf) - LeafAngle(n, Active, m, t); B.AnimDA = -A.AnimDA; }
                            A.AnimT0 = nw; B.AnimT0 = nw;
                            par.Leaves[t] = A; par.Leaves[dragLeaf] = B; dragLeaf = t; changed = true;
                        }
                        Leaf = dragLeaf; Hover = Active;
                    }
                    Redraw(); return;
                }
            }
            if (Track(dx, dy)) Redraw();
        }
        public void Release(double dx, double dy)
        {
            if (!Pinned || !down) return;
            down = false;
            if (dragging)
            {
                dragging = false; dragSlice = -1; dragLeaf = -1;
                if (changed && OnArranged != null) OnArranged();
                Track(dx, dy); Redraw(); return;
            }
            string r = Result();
            if (r != "" && OnPick != null) OnPick(r);
        }
        protected override void OnMouseDown(MouseEventArgs e) { base.OnMouseDown(e); if (Pinned && e.Button == MouseButtons.Left) { Capture = true; Press(e.X - W / 2.0, e.Y - W / 2.0); } }
        protected override void OnMouseMove(MouseEventArgs e) { base.OnMouseMove(e); if (Pinned) PointerMove(e.X - W / 2.0, e.Y - W / 2.0); }
        protected override void OnMouseUp(MouseEventArgs e) { base.OnMouseUp(e); if (Pinned && e.Button == MouseButtons.Left) { Capture = false; Release(e.X - W / 2.0, e.Y - W / 2.0); } }
        // the arrangement as one string: slice ids, then "slice:leaf,leaf" groups
        public string Arrangement()
        {
            StringBuilder sb = new StringBuilder(); bool first = true;
            foreach (Slice s in Slices) { if (!first) sb.Append(','); sb.Append(s.Id); first = false; }
            sb.Append('|'); first = true;
            foreach (Slice s in Slices)
            {
                if (s.Leaves == null || s.Leaves.Count == 0) continue;
                if (!first) sb.Append(';'); first = false;
                sb.Append(s.Id).Append(':');
                for (int k = 0; k < s.Leaves.Count; k++) { if (k > 0) sb.Append(','); sb.Append(s.Leaves[k].Id); }
            }
            return sb.ToString();
        }
        public void OpenAt(Point c)
        {
            Location = new Point(c.X - W / 2, c.Y - W / 2); Hover = -1; Active = -1; Leaf = -1; OnParent = false; Opened = DateTime.UtcNow; FadingOut = false; ActiveSince = DateTime.MinValue;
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
                using (Graphics g = Graphics.FromImage(bmp))
                {
                    double sc = FadingOut ? 1.0 - 0.05 * Ease((DateTime.UtcNow - CloseT0).TotalMilliseconds / 120.0) : 0.92 + 0.08 * Ease((DateTime.UtcNow - Opened).TotalMilliseconds / 130.0);
                    LeafP = LeafProgress();
                    g.TranslateTransform(W / 2f, W / 2f); g.ScaleTransform((float)sc, (float)sc); g.TranslateTransform(-W / 2f, -W / 2f);
                    DrawWheel(g, W, Slices, Hover, Active, Leaf);
                    LeafP = 1.0;
                }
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
                    case "align":
                        g.DrawLine(p, x - 10, y - 11, x - 10, y + 11); g.DrawRectangle(p, x - 6, y - 8, 18, 6); g.DrawRectangle(p, x - 6, y + 3, 10, 6); break;
                    case "anchor":
                        g.DrawEllipse(p, x - 6, y - 6, 12, 12); g.FillEllipse(b, x - 2, y - 2, 4, 4);
                        g.DrawLine(p, x - 12, y, x - 8, y); g.DrawLine(p, x + 8, y, x + 12, y); g.DrawLine(p, x, y - 12, x, y - 8); g.DrawLine(p, x, y + 8, x, y + 12); break;
                    case "precomp":
                        using (GraphicsPath rp = Round(x - 12, y - 10, 24, 20, 4)) g.DrawPath(p, rp);
                        g.DrawRectangle(p, x - 6, y - 4, 12, 9); break;
                    case "decompose":
                        g.DrawRectangle(p, x - 13, y - 6, 6, 12); g.DrawRectangle(p, x - 3, y - 6, 6, 12); g.DrawRectangle(p, x + 7, y - 6, 6, 12); break;
                    case "sepcomp":
                        g.DrawRectangle(p, x - 12, y - 8, 10, 16); g.DrawRectangle(p, x + 2, y - 8, 10, 16); break;
                    case "uncomp":
                        p.DashStyle = DashStyle.Dash; g.DrawRectangle(p, x - 12, y - 10, 24, 20); p.DashStyle = DashStyle.Solid;
                        g.FillRectangle(b, x - 4, y - 4, 8, 8); break;
                    case "al-left":
                        g.DrawLine(p, x - 10, y - 11, x - 10, y + 11); g.DrawRectangle(p, x - 6, y - 8, 16, 6); g.DrawRectangle(p, x - 6, y + 3, 9, 6); break;
                    case "al-hcenter":
                        g.DrawLine(p, x, y - 11, x, y + 11); g.DrawRectangle(p, x - 9, y - 8, 18, 6); g.DrawRectangle(p, x - 5, y + 3, 10, 6); break;
                    case "al-right":
                        g.DrawLine(p, x + 10, y - 11, x + 10, y + 11); g.DrawRectangle(p, x - 6, y - 8, 16, 6); g.DrawRectangle(p, x + 1, y + 3, 9, 6); break;
                    case "al-top":
                        g.DrawLine(p, x - 11, y - 10, x + 11, y - 10); g.DrawRectangle(p, x - 8, y - 6, 6, 16); g.DrawRectangle(p, x + 2, y - 6, 6, 9); break;
                    case "al-vcenter":
                        g.DrawLine(p, x - 11, y, x + 11, y); g.DrawRectangle(p, x - 8, y - 9, 6, 18); g.DrawRectangle(p, x + 2, y - 5, 6, 10); break;
                    case "al-bottom":
                        g.DrawLine(p, x - 11, y + 10, x + 11, y + 10); g.DrawRectangle(p, x - 8, y - 6, 6, 16); g.DrawRectangle(p, x + 2, y + 1, 6, 9); break;
                    case "al-disth":
                        g.DrawLine(p, x - 10, y - 10, x - 10, y + 10); g.DrawLine(p, x + 10, y - 10, x + 10, y + 10); g.DrawRectangle(p, x - 3, y - 8, 6, 16); break;
                    case "al-distv":
                        g.DrawLine(p, x - 10, y - 10, x + 10, y - 10); g.DrawLine(p, x - 10, y + 10, x + 10, y + 10); g.DrawRectangle(p, x - 8, y - 3, 16, 6); break;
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
            DrawWheel(g, size, sl, hover, HasLeaves(sl, hover) ? hover : -1, -1);
        }
        static void SectorPath(GraphicsPath p, float cx, float cy, float ri, float ro, float a0, float sw)
        {
            p.AddArc(cx - ro, cy - ro, 2 * ro, 2 * ro, a0, sw);
            p.AddArc(cx - ri, cy - ri, 2 * ri, 2 * ri, a0 + sw, -sw);
            p.CloseFigure();
        }
        static void DrawAnchorGlyph(Graphics g, int k, float x, float y, Color col)
        {
            // a rectangle with a dot exactly on one of its 9 edge / centre points (centre of the dot = the point)
            int row = k / 3, c = k % 3;
            x = (float)Math.Round(x); y = (float)Math.Round(y);
            // faint full rectangle + the active part drawn bold: an L bracket on a corner, a segment on an edge, a plus in the centre
            using (Pen dim = new Pen(Color.FromArgb(95, col), 2f))
            using (Pen hi = new Pen(col, 3f))
            {
                g.DrawRectangle(dim, x - 12, y - 9, 24, 18);
                hi.StartCap = LineCap.Square; hi.EndCap = LineCap.Square;
                float px = x + (c - 1) * 12f, py = y + (row - 1) * 9f;
                if (row == 1 && c == 1) { g.DrawLine(hi, x - 4, y, x + 4, y); g.DrawLine(hi, x, y - 4, x, y + 4); }
                else if (row != 1 && c != 1) { float sx = c == 0 ? 1f : -1f, sy = row == 0 ? 1f : -1f; g.DrawLine(hi, px + sx * 9f, py, px, py); g.DrawLine(hi, px, py, px, py + sy * 7f); }
                else if (row == 1) g.DrawLine(hi, px, y - 5, px, y + 5);
                else g.DrawLine(hi, x - 6, py, x + 6, py);
            }
        }
        // ---- animation helpers: LeafP = progress of the second ring / popup easing in (1 = done), Rem = how much of a swap move is left
        public static double LeafP = 1.0;
        public static double Ease(double t) { t = Math.Max(0.0, Math.Min(1.0, t)); return 1.0 - Math.Pow(1.0 - t, 3.0); }
        static Color Fa(Color c) { return LeafP >= 1.0 ? c : Color.FromArgb((int)(c.A * Math.Max(0.0, Math.Min(1.0, LeafP))), c); }
        public static double Rem(Slice s)
        {
            if (s.AnimT0 == DateTime.MinValue) return 0.0;
            double t = (DateTime.UtcNow - s.AnimT0).TotalMilliseconds / 200.0;
            return t >= 1.0 ? 0.0 : 1.0 - Ease(t);
        }
        static void DrawLeaves(Graphics g, float cx, float cy, List<Slice> sl, int active, int leaf)
        {
            int n = sl.Count; Slice s = sl[active]; int m = s.Leaves.Count;
            using (Font f = new Font("Segoe UI Semibold", 12f, FontStyle.Regular, GraphicsUnit.Pixel))
            using (StringFormat sf = new StringFormat())
            {
                sf.Alignment = StringAlignment.Center; sf.LineAlignment = StringAlignment.Center;
                if (IsPopup(s))
                {
                    PopGeom pg = Popup(n, active, s); bool list = s.Layout == "list";
                    double pac = (active * (360.0 / n) - 90.0) * Math.PI / 180.0; float pq = (float)(1.0 - LeafP);
                    GraphicsState gst = g.Save(); g.TranslateTransform(-(float)Math.Cos(pac) * 22f * pq, -(float)Math.Sin(pac) * 22f * pq);   // slides out from the slice
                    using (GraphicsPath bp = Round(cx + pg.Box.X, cy + pg.Box.Y, pg.Box.Width, pg.Box.Height, 14))
                    {
                        using (SolidBrush bb = new SolidBrush(Fa(Color.FromArgb(236, Theme.Bg)))) g.FillPath(bb, bp);
                        using (Pen pen = new Pen(Fa(Color.FromArgb(48, 255, 255, 255)), 1f)) g.DrawPath(pen, bp);
                    }
                    using (StringFormat lf = new StringFormat())
                    {
                        lf.Alignment = StringAlignment.Near; lf.LineAlignment = StringAlignment.Center;
                        for (int k = 0; k < m && k < pg.Tiles.Length; k++)
                        {
                            RectangleF t = pg.Tiles[k]; double rem = Rem(s.Leaves[k]);
                            float tx = cx + t.X + (float)(s.Leaves[k].AnimDX * rem), ty = cy + t.Y + (float)(s.Leaves[k].AnimDY * rem);
                            bool hot = k == leaf; Color fg = Fa(hot ? Theme.OnAccent : Theme.Text);
                            using (GraphicsPath rp = Round(tx, ty, t.Width, t.Height, 9))
                            {
                                using (SolidBrush b = new SolidBrush(Fa(hot ? Color.FromArgb(244, Theme.Accent) : Color.FromArgb(236, Theme.Panel)))) g.FillPath(b, rp);
                                using (Pen pen = new Pen(Fa(Color.FromArgb(hot ? 0 : 36, 255, 255, 255)), 1f)) g.DrawPath(pen, rp);
                            }
                            if (list)
                            {
                                DrawIcon(g, s.Leaves[k].Icon, (float)Math.Round(tx + 22f), (float)Math.Round(ty + t.Height / 2f), fg);
                                using (SolidBrush tb = new SolidBrush(fg)) g.DrawString(s.Leaves[k].Label ?? "", f, tb, new RectangleF(tx + 42f, ty, t.Width - 46f, t.Height), lf);
                            }
                            else if (s.Id == "anchor") DrawAnchorGlyph(g, k, tx + t.Width / 2f, ty + t.Height / 2f, fg);
                            else DrawIcon(g, s.Leaves[k].Icon, (float)Math.Round(tx + t.Width / 2f), (float)Math.Round(ty + t.Height / 2f), fg);
                        }
                    }
                    g.Restore(gst);
                    return;
                }
                float step = (float)LeafStep(m);
                for (int j = 0; j < m; j++)
                {
                    double at = LeafAngle(n, active, m, j) + s.Leaves[j].AnimDA * Rem(s.Leaves[j]);
                    float a0 = (float)(at - 90.0 - step / 2.0 + 1.0), sw = step - 2f;
                    bool hot = j == leaf;
                    float ro = hot ? (float)LOut + 8f : (float)LOut;
                    ro = (float)LIn + (ro - (float)LIn) * (float)LeafP;   // the ring grows outward from the slice
                    using (GraphicsPath p = new GraphicsPath())
                    {
                        SectorPath(p, cx, cy, (float)LIn, ro, a0, sw);
                        using (SolidBrush b = new SolidBrush(Fa(hot ? Color.FromArgb(244, Theme.Accent) : Color.FromArgb(236, Theme.Panel)))) g.FillPath(b, p);
                        using (Pen pen = new Pen(Fa(Color.FromArgb(hot ? 0 : 36, 255, 255, 255)), 1f)) g.DrawPath(pen, p);
                    }
                    double rad = (at - 90.0) * Math.PI / 180.0; float rm = (float)(LIn + LOut) / 2f;
                    float px = cx + (float)(rm * Math.Cos(rad)), py = cy + (float)(rm * Math.Sin(rad));
                    Color fg = Fa(hot ? Theme.OnAccent : Theme.Text);
                    DrawIcon(g, s.Leaves[j].Icon, px, py - 9, fg);
                    using (SolidBrush tb = new SolidBrush(fg)) g.DrawString(s.Leaves[j].Label ?? "", f, tb, new RectangleF(px - 44, py + 8, 88, 18), sf);
                }
            }
        }
        public static void DrawWheel(Graphics g, int size, List<Slice> sl, int hover, int active, int leaf)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAlias;
            g.Clear(Color.Transparent);
            float cx = size / 2f, cy = size / 2f, R = (float)Ring, r0 = (float)Inner;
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
                        float ac = i * step - 90f + (float)(sl[i].AnimDA * Rem(sl[i])), a0 = ac - step / 2f + gap / 2f, sw = step - gap;
                        float ro = (i == hover) ? R + 8 : R;
                        using (GraphicsPath p = new GraphicsPath())
                        {
                            SectorPath(p, cx, cy, r0, ro, a0, sw);
                            using (SolidBrush b = new SolidBrush(i == hover ? Color.FromArgb(244, Theme.Accent) : Color.FromArgb(236, Theme.Panel))) g.FillPath(b, p);
                            using (Pen pen = new Pen(Color.FromArgb(i == hover ? 0 : 36, 255, 255, 255), 1f)) g.DrawPath(pen, p);
                        }
                        double rad = ac * Math.PI / 180.0; float rm = (R + r0) / 2f;
                        float px = cx + (float)(rm * Math.Cos(rad)), py = cy + (float)(rm * Math.Sin(rad));
                        Color fg = (i == hover) ? Theme.OnAccent : Theme.Text;
                        DrawIcon(g, sl[i].Icon, px, py - 12, fg);
                        using (SolidBrush tb = new SolidBrush(fg)) g.DrawString(sl[i].Label ?? "", f, tb, new RectangleF(px - 50, py + 8, 100, 22), sf);
                        if (HasLeaves(sl, i))
                        {
                            // small chevron on the outer edge: this slice opens a second ring
                            double ra = R - 9; float qx = cx + (float)(ra * Math.Cos(rad)), qy = cy + (float)(ra * Math.Sin(rad));
                            using (SolidBrush db = new SolidBrush(Color.FromArgb(i == hover ? 230 : 130, fg))) g.FillEllipse(db, qx - 2.5f, qy - 2.5f, 5f, 5f);
                        }
                    }
                }
                if (HasLeaves(sl, active)) DrawLeaves(g, cx, cy, sl, active, leaf);
            }
            using (SolidBrush b = new SolidBrush(Color.FromArgb(244, Theme.Bg))) g.FillEllipse(b, cx - r0 + 6, cy - r0 + 6, 2 * (r0 - 6), 2 * (r0 - 6));
            using (Pen pen = new Pen(Color.FromArgb(48, 255, 255, 255), 1f)) g.DrawEllipse(pen, cx - r0 + 6, cy - r0 + 6, 2 * (r0 - 6), 2 * (r0 - 6));
            string mid = ShowPinned ? "Esc to close" : "Cancel";
            if (HasLeaves(sl, active) && leaf >= 0 && leaf < sl[active].Leaves.Count) mid = sl[active].Leaves[leaf].Label;
            using (Font f2 = new Font("Segoe UI", 11f, FontStyle.Regular, GraphicsUnit.Pixel))
            using (StringFormat sf2 = new StringFormat())
            {
                sf2.Alignment = StringAlignment.Center; sf2.LineAlignment = StringAlignment.Center;
                using (SolidBrush tb = new SolidBrush(mid == "Cancel" || mid == "Esc to close" ? Theme.Dim : Theme.Text)) g.DrawString(mid, f2, tb, new RectangleF(cx - 40, cy - 10, 80, 20), sf2);
            }
        }
    }

    // ---------------------------------------------------------------- Cut silence waveform preview (layered, click-through, drawn beside the panel over the AE window)
    public class WaveForm : Form
    {
        double[] pk = new double[0]; List<double[]> cuts = new List<double[]>(); double dur = 1, thr = -35; string sum = "", ttl = "Cut silence preview";
        public int Wd = 900, Ht = 250; int px = 0, py = 0, pw = 0, ph = 0; bool hasPanel = false;
        IntPtr dc, dib, oldObj, bits; int sw0 = 0, sh0 = 0;
        bool want = false; double alpha = 0; System.Windows.Forms.Timer tm = new System.Windows.Forms.Timer();
        protected override CreateParams CreateParams
        {
            get { CreateParams cp = base.CreateParams; cp.ExStyle |= 0x80000 | 0x80 | 0x08000000 | 0x8 | 0x20; return cp; }
        }
        protected override bool ShowWithoutActivation { get { return true; } }
        public WaveForm()
        {
            FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual;
            tm.Interval = 15; tm.Tick += delegate { Step(); };
        }
        static double Dbl(Dictionary<string, object> d, string k, double def)
        {
            try { object v; if (d != null && d.TryGetValue(k, out v) && v != null) return Convert.ToDouble(v); } catch (Exception) { }
            return def;
        }
        // parse the data (peaks in dB per column, cut regions in seconds); a message without "pk" keeps the last peaks
        public void Parse(Dictionary<string, object> o)
        {
            object v;
            if (o.TryGetValue("pk", out v) && v is IEnumerable && !(v is string))
            {
                List<double> l = new List<double>();
                foreach (object x in (IEnumerable)v) { try { l.Add(Convert.ToDouble(x)); } catch (Exception) { l.Add(-120); } }
                pk = l.ToArray();
            }
            if (o.ContainsKey("cuts"))
            {
                cuts = new List<double[]>();
                foreach (object x in Io.Arr(o, "cuts"))
                {
                    IEnumerable e = x as IEnumerable; if (e == null) continue;
                    List<double> p = new List<double>(); foreach (object y in e) { try { p.Add(Convert.ToDouble(y)); } catch (Exception) { } }
                    if (p.Count >= 2) cuts.Add(new double[] { p[0], p[1] });
                }
            }
            dur = Math.Max(0.001, Dbl(o, "dur", dur)); thr = Dbl(o, "thr", thr);
            if (o.ContainsKey("sum")) sum = Io.Str(o, "sum");
            if (o.ContainsKey("title")) ttl = Io.Str(o, "title");
            if (o.ContainsKey("pw")) { px = Io.Int(o, "px"); py = Io.Int(o, "py"); pw = Io.Int(o, "pw"); ph = Io.Int(o, "ph"); hasPanel = pw > 0; }
        }
        public void Apply(Dictionary<string, object> o)
        {
            if (Io.Int(o, "show") == 0) { want = false; if (Visible) tm.Start(); return; }
            Parse(o);
            Rectangle wa = (hasPanel ? Screen.FromRectangle(new Rectangle(px, py, Math.Max(1, pw), Math.Max(1, ph))) : Screen.FromPoint(Cursor.Position)).WorkingArea;
            int right = hasPanel ? px - 16 : wa.Right - 16;
            Wd = Math.Max(420, Math.Min(1000, right - (wa.Left + 16))); Ht = 250;
            int x = Math.Max(wa.Left + 8, right - Wd), y = wa.Bottom - Ht - 28;
            Location = new Point(x, y); Size = new Size(Wd, Ht);
            if (!IsHandleCreated) CreateHandle();
            want = true;
            if (!Visible) { alpha = 0; Surface(); Draw(); Show(); }
            Draw(); tm.Start();
        }
        void Step()
        {
            double d = 15.0 / 150.0;
            alpha = want ? Math.Min(1.0, alpha + d) : Math.Max(0.0, alpha - d);
            Draw();
            if (!want && alpha <= 0) { Hide(); tm.Stop(); }
            else if (want && alpha >= 1) tm.Stop();
        }
        void Surface()
        {
            if (dc != IntPtr.Zero && sw0 == Wd && sh0 == Ht) return;
            Free();
            IntPtr scr = N.GetDC(IntPtr.Zero); dc = N.CreateCompatibleDC(scr); N.ReleaseDC(IntPtr.Zero, scr);
            N.BITMAPINFO bi = new N.BITMAPINFO(); bi.biSize = 40; bi.biWidth = Wd; bi.biHeight = -Ht; bi.biPlanes = 1; bi.biBitCount = 32;
            dib = N.CreateDIBSection(dc, ref bi, 0, out bits, IntPtr.Zero, 0); oldObj = N.SelectObject(dc, dib); sw0 = Wd; sh0 = Ht;
        }
        void Free() { if (dc != IntPtr.Zero) { N.SelectObject(dc, oldObj); N.DeleteObject(dib); N.DeleteDC(dc); dc = IntPtr.Zero; } }
        void Draw()
        {
            if (!IsHandleCreated) return;
            Surface();
            double e = WheelForm.Ease(alpha);
            using (Bitmap bmp = new Bitmap(Wd, Ht, PixelFormat.Format32bppPArgb))
            {
                using (Graphics g = Graphics.FromImage(bmp)) DrawPanel(g, Wd, Ht);
                BitmapData d = bmp.LockBits(new Rectangle(0, 0, Wd, Ht), ImageLockMode.ReadOnly, PixelFormat.Format32bppPArgb);
                N.CopyMem(bits, d.Scan0, (UIntPtr)(uint)(Wd * Ht * 4)); bmp.UnlockBits(d);
            }
            N.SIZE sz = new N.SIZE(Wd, Ht); N.POINT src = new N.POINT(0, 0); N.POINT dst = new N.POINT(Left, Top + (int)((1.0 - e) * 14));
            N.BLENDFUNCTION bf = new N.BLENDFUNCTION(); bf.BlendOp = 0; bf.BlendFlags = 0; bf.SourceConstantAlpha = (byte)(255 * e); bf.AlphaFormat = 1;
            N.UpdateLayeredWindow(Handle, IntPtr.Zero, ref dst, ref sz, dc, ref src, 0, ref bf, 2);
        }
        protected override void Dispose(bool disposing) { Free(); base.Dispose(disposing); }
        static string FmtT(double t) { int m = (int)(t / 60); double s = t - m * 60; return m + ":" + (s < 10 ? "0" : "") + s.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture); }
        public void PaintTo(Bitmap bmp) { using (Graphics g = Graphics.FromImage(bmp)) DrawPanel(g, bmp.Width, bmp.Height); }
        void DrawPanel(Graphics g, int w, int h)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAlias; g.Clear(Color.Transparent);
            Color red = Color.FromArgb(255, 69, 58);
            using (GraphicsPath bp = WheelForm.Round(0.5f, 0.5f, w - 1, h - 1, 16))
            {
                using (SolidBrush b = new SolidBrush(Color.FromArgb(244, Theme.Bg))) g.FillPath(b, bp);
                using (Pen p = new Pen(Color.FromArgb(56, 255, 255, 255), 1f)) g.DrawPath(p, bp);
            }
            using (Font ft = new Font("Segoe UI Semibold", 14f, FontStyle.Regular, GraphicsUnit.Pixel))
            using (Font fs = new Font("Segoe UI", 12f, FontStyle.Regular, GraphicsUnit.Pixel))
            using (StringFormat far = new StringFormat())
            using (StringFormat mid0 = new StringFormat())
            {
                far.Alignment = StringAlignment.Far; mid0.Alignment = StringAlignment.Center; mid0.LineAlignment = StringAlignment.Center;
                using (SolidBrush tb = new SolidBrush(Theme.Text)) g.DrawString(ttl, ft, tb, 20f, 14f);
                using (SolidBrush db = new SolidBrush(Theme.Dim)) g.DrawString(sum, fs, db, new RectangleF(w - 20 - 560, 16, 560, 20), far);
                float x0 = 20f, y0 = 46f, W = w - 40f, H = h - 46f - 36f, mid = y0 + H / 2f;
                using (GraphicsPath ap = WheelForm.Round(x0, y0, W, H, 10)) using (SolidBrush ab = new SolidBrush(Color.FromArgb(200, Theme.Panel))) g.FillPath(ab, ap);
                if (pk.Length == 0)
                {
                    using (SolidBrush db = new SolidBrush(Theme.Dim)) g.DrawString("Select a clip and press Analyze", fs, db, new RectangleF(x0, y0, W, H), mid0);
                    return;
                }
                using (SolidBrush cb = new SolidBrush(Color.FromArgb(52, red)))
                    foreach (double[] c in cuts) g.FillRectangle(cb, (float)(x0 + c[0] / dur * W), y0, (float)Math.Max(1.0, (c[1] - c[0]) / dur * W), H);
                int N0 = pk.Length, cw = (int)W;
                using (SolidBrush ba = new SolidBrush(Theme.Accent)) using (SolidBrush br = new SolidBrush(red))
                {
                    for (int xi = 0; xi < cw; xi++)
                    {
                        int lo = (int)((double)xi / cw * N0), hi = Math.Max(lo + 1, (int)((double)(xi + 1) / cw * N0)); double m = -120;
                        for (int k = lo; k < hi && k < N0; k++) if (pk[k] > m) m = pk[k];
                        double t = (xi + 0.5) / cw * dur; bool inCut = false;
                        foreach (double[] c in cuts) if (t >= c[0] && t <= c[1]) { inCut = true; break; }
                        float hh = (float)Math.Max(0.5, Math.Max(0.0, Math.Min(1.0, (m + 80.0) / 80.0)) * (H / 2f - 3f));
                        g.FillRectangle(inCut ? br : ba, x0 + xi, mid - hh, 1f, hh * 2f);
                    }
                }
                float ty = (float)(Math.Max(0.0, Math.Min(1.0, (thr + 80.0) / 80.0)) * (H / 2f - 3f));
                using (Pen dp = new Pen(Color.FromArgb(120, 255, 255, 255), 1f))
                {
                    dp.DashStyle = DashStyle.Dash; g.DrawLine(dp, x0, mid - ty, x0 + W, mid - ty); g.DrawLine(dp, x0, mid + ty, x0 + W, mid + ty);
                }
                using (SolidBrush db = new SolidBrush(Theme.Dim))
                {
                    g.DrawString("0:00.0", fs, db, x0, y0 + H + 8f); g.DrawString(FmtT(dur), fs, db, new RectangleF(x0 + W - 120, y0 + H + 8f, 120, 20), far);
                    g.DrawString(thr.ToString("0", System.Globalization.CultureInfo.InvariantCulture) + " dB", fs, db, x0 + 8f, mid - ty - 17f);
                }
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
        WaveForm wave = new WaveForm();
        FxForm fx = new FxForm();
        Bind active = null; Point origCursor, wheelCenter; bool escSeen = false;
        // double tap on the wheel shortcut pins the wheel open
        bool pinned = false, pinLb = false; DateTime downAt = DateTime.MinValue, lastTapUp = DateTime.MinValue; bool dblTap = false;
        System.Windows.Forms.Timer pinTimer = new System.Windows.Forms.Timer(), fadeTimer = new System.Windows.Forms.Timer();
        uint lastPid = 0; string lastName = "";

        public Host(bool any)
        {
            anyApp = any;
            IntPtr h = this.Handle;   // force handle creation (form is never shown)
            fgTimer.Interval = 250; fgTimer.Tick += delegate { CheckForeground(); }; fgTimer.Start();
            holdTimer.Interval = 15; holdTimer.Tick += delegate { HoldTick(); };
            mouseTimer.Interval = 15; mouseTimer.Tick += delegate { MouseTick(); };
            capTimer.Interval = 15; capTimer.Tick += delegate { CaptureTick(); };
            pinTimer.Interval = 16; pinTimer.Tick += delegate { PinTick(); };
            fadeTimer.Interval = 15; fadeTimer.Tick += delegate { if (!wheel.StepClose()) fadeTimer.Stop(); };
            wheel.OnPick = delegate (string pick) { ClosePinned(true); Io.Emit("wheel|" + pick); };
            wheel.OnArranged = delegate { Io.Emit("wheel|order|" + wheel.Arrangement()); };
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
            if (pinned && b.Overlay == "wheel") { ClosePinned(true); return; }   // the shortcut again closes a pinned wheel
            if (active != null || fx.Visible || capTimer.Enabled) return;
            Io.Emit("key|" + b.Name + "|down");
            if (b.Overlay == "wheel")
            {
                DateTime nowT = DateTime.UtcNow; dblTap = (nowT - lastTapUp).TotalMilliseconds < 450; downAt = nowT;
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
                bool ch = wheel.Track(p.X - wheelCenter.X, p.Y - wheelCenter.Y);
                byte a = wheel.Ramp();
                if (ch || a < 255 || wheel.Animating()) wheel.Render(a);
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
                string res = wheel.Result();
                bool quick = !escSeen && res == "" && (DateTime.UtcNow - downAt).TotalMilliseconds < 260;
                if (quick && dblTap) { lastTapUp = DateTime.MinValue; PinWheel(); Io.Emit("key|" + b.Name + "|up"); return; }
                lastTapUp = quick ? DateTime.UtcNow : DateTime.MinValue;
                FadeWheel();
                N.SetCursorPos(origCursor.X, origCursor.Y);
                string pick = (!escSeen && res != "") ? res : "cancel";
                Io.Emit("wheel|" + pick);
            }
            Io.Emit("key|" + b.Name + "|up");
        }

        void PinWheel()
        {
            pinned = true; pinLb = true; wheel.SetPinned(true); wheel.Render(255); pinTimer.Start();
        }
        void ClosePinned(bool restoreCursor)
        {
            pinTimer.Stop(); pinned = false; wheel.SetPinned(false); FadeWheel();
            if (restoreCursor) N.SetCursorPos(origCursor.X, origCursor.Y);
        }
        void FadeWheel() { wheel.BeginClose(); fadeTimer.Start(); }
        void PinTick()
        {
            if (!pinned) { pinTimer.Stop(); return; }
            if (wheel.Animating()) wheel.Render(255);
            if ((N.GetAsyncKeyState(0x1B) & 0x8000) != 0) { ClosePinned(true); return; }
            bool lb = (N.GetAsyncKeyState(1) & 0x8000) != 0;
            if (lb && !pinLb)
            {
                N.POINT p; N.GetCursorPos(out p);
                if (!wheel.HitsWheel(p.X - wheelCenter.X, p.Y - wheelCenter.Y)) { ClosePinned(false); return; }   // click outside: close, leave the cursor where it is
            }
            pinLb = lb;
        }

        static Slice ParseSlice(Dictionary<string, object> d)
        {
            Slice s = new Slice(); s.Id = Io.Str(d, "id"); s.Label = Io.Str(d, "label"); s.Icon = Io.Str(d, "icon"); if (s.Icon == "") s.Icon = s.Id;
            return s;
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
                        Slice s = ParseSlice(d);
                        string lay = Io.Str(d, "layout"); s.Layout = lay; s.Act = Io.Int(d, "act") == 1 || Io.Str(d, "act") == "True";
                        foreach (object y in Io.Arr(d, "leaves"))
                        {
                            Dictionary<string, object> ld = y as Dictionary<string, object>; if (ld == null) continue;
                            if (s.Leaves == null) s.Leaves = new List<Slice>();
                            s.Leaves.Add(ParseSlice(ld));
                        }
                        wheel.Slices.Add(s);
                    }
                    break;
                case "wave": wave.Apply(o); break;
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
            Check("pick 6 slices bottom", WheelForm.Pick(0, 100, 6, 52) == 3);
            Check("keyname space/F1/XButton1/A", KeyName(32) == "Space" && KeyName(0x70) == "F1" && KeyName(5) == "XButton1" && KeyName(0x41) == "A" && KeyName(6) == "XButton2");
            Check("comboname", ComboName(3, 5) == "Ctrl+Alt+XButton1" && ComboName(0, 0x86) == "F23" && ComboName(4, 6) == "Shift+XButton2");
            Check("mods readable", CurrentMods() >= 0);
            Check("mouse button state readable", !IsDown(5) || IsDown(5));
            Dictionary<string, object> mo = js.DeserializeObject("{\"type\":\"bind\",\"binds\":[{\"id\":\"wheel\",\"mods\":2,\"vk\":5,\"mouse\":1,\"mode\":\"hold\",\"overlay\":\"wheel\"}]}") as Dictionary<string, object>;
            int mcount = 0; foreach (object x in Io.Arr(mo, "binds")) { Dictionary<string, object> d = x as Dictionary<string, object>; if (d != null && Io.Int(d, "mouse") == 1) mcount++; }
            Check("mouse bind json", mcount == 1);
            Check("theme parse", Theme.Parse("#0a84ff", Color.Black).B == 255 && Theme.Parse("zz", Color.Red) == Color.Red);
            // wheel render: six slices, second ring for Align / Anchor / Precomp
            List<Slice> sl = new List<Slice>();
            string[] ids = new string[] { "null", "adj", "solid", "align", "anchor", "precomp" };
            string[] labs = new string[] { "Null", "Adjustment", "Solid", "Align", "Anchor", "Precomp" };
            for (int i = 0; i < 6; i++) { Slice s = new Slice(); s.Id = ids[i]; s.Label = labs[i]; s.Icon = ids[i]; sl.Add(s); }
            string[] alId = new string[] { "left", "hcenter", "right", "top", "vcenter", "bottom", "disth", "distv" };
            string[] alLb = new string[] { "Left", "H centre", "Right", "Top", "V centre", "Bottom", "Dist H", "Dist V" };
            sl[3].Leaves = new List<Slice>(); sl[3].Layout = "grid";
            for (int i = 0; i < 8; i++) { Slice s = new Slice(); s.Id = alId[i]; s.Label = alLb[i]; s.Icon = "al-" + alId[i]; sl[3].Leaves.Add(s); }
            string[] anId = new string[] { "tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br" };
            sl[4].Leaves = new List<Slice>(); sl[4].Layout = "grid";
            for (int i = 0; i < 9; i++) { Slice s = new Slice(); s.Id = anId[i]; s.Label = anId[i]; s.Icon = anId[i]; sl[4].Leaves.Add(s); }
            string[] pcId = new string[] { "precomp", "sep", "uncomp" };
            string[] pcLb = new string[] { "Precomp", "Sep comp", "Uncomp" };
            sl[5].Leaves = new List<Slice>(); sl[5].Act = true; sl[5].Layout = "ring";
            for (int i = 0; i < 3; i++) { Slice s = new Slice(); s.Id = pcId[i]; s.Label = pcLb[i]; s.Icon = i == 1 ? "sepcomp" : pcId[i]; sl[5].Leaves.Add(s); }
            WheelForm wt = new WheelForm(); wt.Slices = sl;
            wt.Track(0, 100); Check("track align slice", wt.Hover == 3 && wt.Active == 3 && wt.Leaf == -1 && wt.Result() == "");
            WheelForm.PopGeom ap = WheelForm.Popup(6, 3, sl[3]);
            wt.Track(0, 100); wt.Track(ap.Tiles[0].X + 5, ap.Tiles[0].Y + 5); Check("track align tile 0 (Left)", wt.Active == 3 && wt.Leaf == 0 && wt.Result() == "align:left");
            wt.Track(0, 100); wt.Track(ap.Tiles[7].X + 5, ap.Tiles[7].Y + 5); Check("track align tile 7 (Dist V)", wt.Active == 3 && wt.Leaf == 7 && wt.Result() == "align:distv");
            Check("align bottom row has 2 wide tiles", Math.Abs(ap.Tiles[6].Width - 69f) < 0.01 && Math.Abs(ap.Tiles[7].Width - 69f) < 0.01 && ap.Tiles[0].Width == 44f);
            wt.Track(0, 100); wt.Track(0, 400); Check("far outside = cancel", wt.Result() == "");
            wt.Track(0, -100); Check("track null slice", wt.Result() == "null" && wt.Active == -1);
            wt.Track(-100, -60); Check("precomp slice release runs precomp", wt.Hover == 5 && wt.Result() == "precomp");
            WheelForm.PopGeom gp = WheelForm.Popup(6, 4, sl[4]);
            wt.Track(-87, 50); /* slice 4 (lower left) */
            RectangleF t8 = gp.Tiles[8], t4 = gp.Tiles[4];
            wt.Track(t8.X + t8.Width / 2, t8.Y + t8.Height / 2); Check("anchor grid bottom right", wt.Active == 4 && wt.Leaf == 8 && wt.Result() == "anchor:br");
            wt.Track(t4.X + t4.Width / 2, t4.Y + t4.Height / 2); Check("anchor grid centre", wt.Leaf == 4);
            bool even = true; for (int k = 1; k < 9; k++) even &= Math.Abs(gp.Tiles[k].Width - 44f) < 0.01 && Math.Abs((gp.Tiles[k].X - gp.Tiles[k - 1].X) - (k % 3 == 0 ? -100f : 50f)) < 0.01;
            Check("anchor tiles even (44px, 6px gaps)", even);
            float minD = 9999f; foreach (RectangleF tt in new RectangleF[] { gp.Box }) { float nx = Math.Max(tt.Left, Math.Min(0, tt.Right)), ny = Math.Max(tt.Top, Math.Min(0, tt.Bottom)); minD = (float)Math.Sqrt(nx * nx + ny * ny); }
            Check("anchor popup attached just outside the ring", minD >= 158f && minD <= 176f);
            wt.Track(t4.X + t4.Width / 2, t4.Y + t4.Height / 2); wt.Track(0, -100); Check("leaving the popup to a plain slice drops it", wt.Active == -1);
            string outp = Environment.GetEnvironmentVariable("SIPHON_SELFTEST_PNG");
            string[] ps = new string[] { "", "-align", "-anchor", "-precomp" };
            for (int v = 0; v < 4; v++)
            {
                using (Bitmap bmp = new Bitmap(WheelForm.W, WheelForm.W, PixelFormat.Format32bppPArgb))
                {
                    using (Graphics g = Graphics.FromImage(bmp))
                    {
                        if (v == 0) WheelForm.DrawWheel(g, WheelForm.W, sl, 1);
                        else if (v == 1) WheelForm.DrawWheel(g, WheelForm.W, sl, 3, 3, 7);
                        else if (v == 2) WheelForm.DrawWheel(g, WheelForm.W, sl, 4, 4, 4);
                        else WheelForm.DrawWheel(g, WheelForm.W, sl, 5, 5, 1);
                    }
                    if (v == 0)
                    {
                        Check("wheel corner transparent", bmp.GetPixel(2, 2).A == 0);
                        Check("wheel centre drawn", bmp.GetPixel(WheelForm.W / 2, WheelForm.W / 2 + 30).A > 200);
                        Check("wheel slice drawn", bmp.GetPixel(WheelForm.W / 2, WheelForm.W / 2 - 100).A > 200);
                    }
                    if (!string.IsNullOrEmpty(outp)) { try { bmp.Save(outp.Replace(".png", ps[v] + ".png"), ImageFormat.Png); } catch (Exception) { } }
                }
            }
            // pinned mode: click runs, dragging swaps places and reports the new arrangement
            string picked = ""; int arranged = 0; wt.OnPick = delegate (string r) { picked = r; }; wt.OnArranged = delegate { arranged++; };
            wt.SetPinned(true);
            wt.Press(0, -100); wt.Release(0, -100); Check("pinned click runs the slice", picked == "null");
            wt.Press(0, -100); wt.PointerMove(86, -50); wt.Release(86, -50);
            Check("pinned drag swaps two slices", sl[0].Id == "adj" && sl[1].Id == "null" && arranged == 1 && wt.Arrangement().StartsWith("adj,null,solid,align,anchor,precomp|"));
            wt.Track(0, 100); WheelForm.PopGeom ap2 = WheelForm.Popup(6, 3, sl[3]);
            wt.Press(ap2.Tiles[0].X + 5, ap2.Tiles[0].Y + 5); wt.PointerMove(ap2.Tiles[1].X + 5, ap2.Tiles[1].Y + 5); wt.Release(ap2.Tiles[1].X + 5, ap2.Tiles[1].Y + 5);
            Check("pinned drag swaps two leaves", sl[3].Leaves[0].Id == "hcenter" && sl[3].Leaves[1].Id == "left" && arranged == 2 && wt.Arrangement().Contains("align:hcenter,left,right"));
            Check("pinned wheel hit test", wt.HitsWheel(0, 100) && !wt.HitsWheel(330, 330));
            Check("swap animation running", WheelForm.Rem(sl[1]) > 0.5 && wt.Animating());
            wt.SetPinned(false);
            // waveform preview render
            WaveForm wf = new WaveForm(); Dictionary<string, object> wo = new Dictionary<string, object>();
            List<object> wp = new List<object>(); List<object> wc = new List<object>(); Random rn = new Random(3); bool inQ = false; double qs = 0;
            for (int i = 0; i < 700; i++)
            {
                bool quiet = (i % 140) < 34 || (i % 140) > 112;
                double env = Math.Abs(Math.Sin(i / 37.0)) * Math.Abs(Math.Sin(i / 11.0 + 1));
                wp.Add(quiet ? -66 + rn.NextDouble() * 10 : -38 + 36 * env + rn.NextDouble() * 3);
                double tt = i / 700.0 * 20.0;
                if (quiet && !inQ) { inQ = true; qs = tt; }
                if (!quiet && inQ) { inQ = false; wc.Add(new object[] { qs, tt }); }
            }
            wo["pk"] = wp.ToArray(); wo["cuts"] = wc.ToArray(); wo["dur"] = 20.0; wo["thr"] = -35; wo["sum"] = "Keeps 14.2 s of 20.0 s, " + wc.Count + " cuts, saves 5.8 s";
            wf.Parse(wo);
            using (Bitmap wbmp = new Bitmap(900, 250, PixelFormat.Format32bppPArgb))
            {
                wf.PaintTo(wbmp);
                Check("wave drawn", wbmp.GetPixel(450, 125).A > 100 && wbmp.GetPixel(1, 1).A < 60);
                if (!string.IsNullOrEmpty(outp)) { try { wbmp.Save(outp.Replace(".png", "-wave.png"), ImageFormat.Png); } catch (Exception) { } }
            }
            // seven slices with Decompose
            List<Slice> s7 = new List<Slice>(sl); Slice dcs = new Slice(); dcs.Id = "decompose"; dcs.Label = "Decompose"; dcs.Icon = "decompose"; s7.Insert(3, dcs);
            using (Bitmap b7 = new Bitmap(WheelForm.W, WheelForm.W, PixelFormat.Format32bppPArgb))
            {
                using (Graphics g7 = Graphics.FromImage(b7)) WheelForm.DrawWheel(g7, WheelForm.W, s7, 3);
                Check("seven slice wheel drawn", b7.GetPixel(WheelForm.W / 2, WheelForm.W / 2 - 100).A > 200);
                if (!string.IsNullOrEmpty(outp)) { try { b7.Save(outp.Replace(".png", "-decomp.png"), ImageFormat.Png); } catch (Exception) { } }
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
