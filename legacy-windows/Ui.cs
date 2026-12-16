using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace InterIp
{
    /// <summary>Colores, tamanos y fuentes de la app.</summary>
    public static class Ui
    {
        public static float Scale = 1f;
        public static int Dp(int v) { return (int)Math.Round(v * Scale); }
        public static Color C(string hex) { return ColorTranslator.FromHtml(hex); }

        public static readonly Color Bg = C("#F4F5F7");
        public static readonly Color Card = Color.White;
        public static readonly Color Border = C("#E5E7EB");
        public static readonly Color BorderHover = C("#CBD5E1");
        public static readonly Color Text = C("#111827");
        public static readonly Color Muted = C("#6B7280");
        public static readonly Color Accent = C("#2563EB");
        public static readonly Color AccentHover = C("#1D4ED8");
        public static readonly Color Green = C("#16A34A");
        public static readonly Color GreenDark = C("#15803D");
        public static readonly Color GreenBg = C("#F0FDF4");
        public static readonly Color GreenBorder = C("#86EFAC");
        public static readonly Color GreenPill = C("#DCFCE7");
        public static readonly Color Red = C("#DC2626");
        public static readonly Color RedHover = C("#B91C1C");
        public static readonly Color RedBg = C("#FEE2E2");
        public static readonly Color Gray = C("#D1D5DB");
        public static readonly Color Pill = C("#F3F4F6");
        public static readonly Color HoverBg = C("#EEF0F3");

        static readonly Dictionary<string, Font> fonts = new Dictionary<string, Font>();
        public static bool HasMdl2;

        public static void Init()
        {
            using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) Scale = g.DpiX / 96f;
            foreach (FontFamily f in FontFamily.Families)
                if (f.Name == "Segoe MDL2 Assets") HasMdl2 = true;
        }

        public static Font F(string family, float pt)
        {
            string key = family + pt.ToString();
            Font f;
            if (!fonts.TryGetValue(key, out f)) { f = new Font(family, pt, FontStyle.Regular, GraphicsUnit.Point); fonts[key] = f; }
            return f;
        }
        public static Font Regular(float pt) { return F("Segoe UI", pt); }
        public static Font Semi(float pt) { return F("Segoe UI Semibold", pt); }
        public static Font Mono(float pt) { return F("Consolas", pt); }
        public static Font Icons(float pt) { return F("Segoe MDL2 Assets", pt); }

        public const TextFormatFlags LeftText = TextFormatFlags.Left | TextFormatFlags.VerticalCenter |
            TextFormatFlags.NoPadding | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis;
        public const TextFormatFlags CenterText = TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter |
            TextFormatFlags.NoPadding | TextFormatFlags.SingleLine;

        public static int TextWidth(string text, Font font)
        {
            return TextRenderer.MeasureText(text, font, new Size(int.MaxValue, int.MaxValue), TextFormatFlags.NoPadding).Width;
        }

        public static Color Blend(Color a, Color b, float t)
        {
            return Color.FromArgb(
                (int)(a.R + (b.R - a.R) * t), (int)(a.G + (b.G - a.G) * t), (int)(a.B + (b.B - a.B) * t));
        }

        public static GraphicsPath Round(Rectangle r, int radius)
        {
            int d = Math.Max(1, Math.Min(radius * 2, Math.Min(r.Width, r.Height)));
            GraphicsPath p = new GraphicsPath();
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        public static void Smooth(Graphics g) { g.SmoothingMode = SmoothingMode.AntiAlias; }
    }

    // ------------------------------------------------------------------ Interruptor

    public class ToggleSwitch : Control
    {
        bool on;
        float pos;
        readonly Timer timer = new Timer();
        public bool AutoFlip;
        public Color OnColor = Ui.Green;
        public event EventHandler UserToggled;

        public ToggleSwitch()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.Selectable, true);
            Cursor = Cursors.Hand;
            Size = new Size(Ui.Dp(46), Ui.Dp(26));
            timer.Interval = 15;
            timer.Tick += delegate
            {
                float target = on ? 1f : 0f;
                pos += (target - pos) * 0.38f;
                if (Math.Abs(target - pos) < 0.02f) { pos = target; timer.Stop(); }
                Invalidate();
            };
        }

        public bool On { get { return on; } }

        public void SetOn(bool value, bool animate)
        {
            on = value;
            if (animate && IsHandleCreated) timer.Start();
            else { timer.Stop(); pos = value ? 1f : 0f; Invalidate(); }
        }

        protected override void OnClick(EventArgs e)
        {
            base.OnClick(e);
            if (AutoFlip) SetOn(!on, true);
            if (UserToggled != null) UserToggled(this, EventArgs.Empty);
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            if (e.KeyCode == Keys.Space) OnClick(EventArgs.Empty);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            Ui.Smooth(g);
            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath path = Ui.Round(r, (Height - 1) / 2))
            using (SolidBrush b = new SolidBrush(Ui.Blend(Ui.Gray, OnColor, pos)))
                g.FillPath(b, path);
            int pad = Ui.Dp(3);
            int d = Height - pad * 2;
            float x = pad + pos * (Width - d - pad * 2);
            using (SolidBrush sh = new SolidBrush(Color.FromArgb(40, 0, 0, 0)))
                g.FillEllipse(sh, x, pad + 1, d, d);
            g.FillEllipse(Brushes.White, x, pad, d, d);
            if (Focused && ShowFocusCues)
                using (Pen p = new Pen(Ui.Accent)) g.DrawRectangle(p, 0, 0, Width - 1, Height - 1);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) timer.Dispose();
            base.Dispose(disposing);
        }
    }

    // ------------------------------------------------------------------ Boton con icono

    public class IconButton : Control
    {
        public string Glyph;        // caracter de Segoe MDL2 Assets
        public string Fallback;     // si el equipo no tiene esa fuente
        public Color HoverBack = Ui.HoverBg;
        public Color HoverFore = Ui.Text;
        bool hover;

        public IconButton(string glyph, string fallback)
        {
            Glyph = glyph; Fallback = fallback;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            Cursor = Cursors.Hand;
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            Ui.Smooth(g);
            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            if (hover)
                using (GraphicsPath p = Ui.Round(r, Ui.Dp(8)))
                using (SolidBrush b = new SolidBrush(HoverBack)) g.FillPath(b, p);
            Color fore = hover ? HoverFore : Ui.Muted;
            Font f = Ui.HasMdl2 ? Ui.Icons(11f) : Ui.Regular(11f);
            TextRenderer.DrawText(g, Ui.HasMdl2 ? Glyph : Fallback, f, ClientRectangle, fore, Ui.CenterText);
        }
    }

    // ------------------------------------------------------------------ Boton redondeado

    public enum BtnStyle { Primary, Secondary, Danger, Ghost }

    public class FlatButton : Control
    {
        public BtnStyle Style = BtnStyle.Secondary;
        bool hover, down;

        public FlatButton(string text, BtnStyle style)
        {
            Text = text; Style = style;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.Selectable, true);
            Cursor = Cursors.Hand;
            Height = Ui.Dp(38);
            Width = Ui.TextWidth(text, Ui.Semi(9.5f)) + Ui.Dp(40);
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; down = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { down = true; Invalidate(); base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { down = false; Invalidate(); base.OnMouseUp(e); }
        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            if (e.KeyCode == Keys.Space || e.KeyCode == Keys.Enter) OnClick(EventArgs.Empty);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            Ui.Smooth(g);
            Color back, fore, border = Color.Empty;
            switch (Style)
            {
                case BtnStyle.Primary:
                    back = down ? Ui.AccentHover : (hover ? Ui.AccentHover : Ui.Accent); fore = Color.White; break;
                case BtnStyle.Danger:
                    back = hover ? Ui.RedHover : Ui.Red; fore = Color.White; break;
                case BtnStyle.Ghost:
                    back = hover ? Ui.HoverBg : BackColor; fore = Ui.Muted; break;
                default:
                    back = hover ? C9FAFB : Color.White; fore = Ui.Text;
                    border = hover ? Ui.BorderHover : Ui.Gray; break;
            }
            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath p = Ui.Round(r, Ui.Dp(9)))
            {
                using (SolidBrush b = new SolidBrush(back)) g.FillPath(b, p);
                if (border != Color.Empty) using (Pen pen = new Pen(border)) g.DrawPath(pen, p);
            }
            TextRenderer.DrawText(g, Text, Ui.Semi(9.5f), ClientRectangle, fore, Ui.CenterText);
            if (Focused && ShowFocusCues)
                using (Pen fp = new Pen(Ui.Accent, 2)) using (GraphicsPath p2 = Ui.Round(new Rectangle(2, 2, Width - 5, Height - 5), Ui.Dp(8)))
                    g.DrawPath(fp, p2);
        }
        static readonly Color C9FAFB = Ui.C("#F9FAFB");
    }

    // ------------------------------------------------------------------ Mensaje de estado

    public class StatusLabel : Control
    {
        string message = "";
        int kind;   // 0 info, 1 ok, 2 error

        public StatusLabel()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        }

        public void Show(string msg, int k) { message = msg; kind = k; Invalidate(); }

        protected override void OnPaint(PaintEventArgs e)
        {
            if (message.Length == 0) return;
            Graphics g = e.Graphics;
            Ui.Smooth(g);
            Color c = kind == 1 ? Ui.GreenDark : (kind == 2 ? Ui.Red : Ui.Muted);
            Color dot = kind == 1 ? Ui.Green : (kind == 2 ? Ui.Red : Ui.Gray);
            Font f = Ui.Regular(9.5f);
            int dotD = Ui.Dp(9), gap = Ui.Dp(10);
            Rectangle textRect = new Rectangle(dotD + gap, 0, Width - dotD - gap, Height);
            TextRenderer.DrawText(g, message, f, textRect, c, Ui.LeftText);
            using (SolidBrush b = new SolidBrush(dot)) g.FillEllipse(b, 0, (Height - dotD) / 2, dotD, dotD);
        }
    }

    // ------------------------------------------------------------------ Encabezado

    public class HeaderPanel : Control
    {
        public string StatusText = "";
        public bool Connected;

        public HeaderPanel()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            Ui.Smooth(g);
            using (LinearGradientBrush br = new LinearGradientBrush(ClientRectangle,
                Ui.C("#0F172A"), Ui.C("#1D4ED8"), LinearGradientMode.Horizontal))
                g.FillRectangle(br, ClientRectangle);

            int padX = Ui.Dp(28);
            TextRenderer.DrawText(g, "Inter-IP", Ui.Semi(20f),
                new Rectangle(padX, Ui.Dp(18), Width, Ui.Dp(36)), Color.White, Ui.LeftText);
            TextRenderer.DrawText(g, "Elige el kit al que te quieres conectar", Ui.Regular(10f),
                new Rectangle(padX, Ui.Dp(54), Width, Ui.Dp(24)), Ui.C("#BFDBFE"), Ui.LeftText);

            // Estado a la derecha
            Font f = Ui.Semi(10f);
            int tw = Ui.TextWidth(StatusText, f);
            int h = Ui.Dp(36), dotD = Ui.Dp(10);
            int w = tw + Ui.Dp(44) + dotD;
            int maxW = Width - padX * 2 - Ui.Dp(170);
            if (w > maxW) { w = maxW; }
            Rectangle chip = new Rectangle(Width - padX - w, (Height - h) / 2, w, h);
            using (GraphicsPath p = Ui.Round(chip, h / 2))
            using (SolidBrush b = new SolidBrush(Color.FromArgb(38, 255, 255, 255))) g.FillPath(b, p);
            using (SolidBrush b = new SolidBrush(Connected ? Ui.C("#4ADE80") : Ui.C("#94A3B8")))
                g.FillEllipse(b, chip.X + Ui.Dp(16), chip.Y + (h - dotD) / 2, dotD, dotD);
            TextRenderer.DrawText(g, StatusText, f,
                new Rectangle(chip.X + Ui.Dp(34), chip.Y, chip.Width - Ui.Dp(46), h), Color.White, Ui.LeftText);
        }
    }

    // ------------------------------------------------------------------ Tarjeta de kit

    public class KitCard : Control
    {
        public Kit Kit;
        public event Action<KitCard> ToggleRequested;
        public event Action<KitCard> EditRequested;
        public event Action<KitCard> DeleteRequested;

        readonly ToggleSwitch toggle = new ToggleSwitch();
        readonly IconButton edit = new IconButton("", "✎");
        readonly IconButton del = new IconButton("", "✕");
        Rectangle pill, badge, nameRect, subRect;
        bool hover;

        public KitCard(ToolTip tips)
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = Ui.Bg;
            Cursor = Cursors.Hand;
            del.HoverBack = Ui.RedBg; del.HoverFore = Ui.Red;
            edit.Size = new Size(Ui.Dp(34), Ui.Dp(34));
            del.Size = edit.Size;
            Controls.Add(toggle); Controls.Add(edit); Controls.Add(del);
            tips.SetToolTip(edit, "Editar kit");
            tips.SetToolTip(del, "Borrar kit");
            toggle.UserToggled += delegate { if (ToggleRequested != null) ToggleRequested(this); };
            edit.Click += delegate { if (EditRequested != null) EditRequested(this); };
            del.Click += delegate { if (DeleteRequested != null) DeleteRequested(this); };
            foreach (Control c in new Control[] { toggle, edit, del })
            {
                c.MouseEnter += delegate { UpdateHover(); };
                c.MouseLeave += delegate { UpdateHover(); };
            }
        }

        public void Bind(Kit kit, bool animate)
        {
            Kit = kit;
            Color cardColor = kit.Active ? Ui.GreenBg : Ui.Card;
            toggle.BackColor = cardColor; edit.BackColor = cardColor; del.BackColor = cardColor;
            toggle.SetOn(kit.Active, animate);
            DoLayout();
            Invalidate();
        }

        void UpdateHover()
        {
            bool h = ClientRectangle.Contains(PointToClient(Cursor.Position));
            if (h != hover) { hover = h; Invalidate(); }
        }

        protected override void OnMouseEnter(EventArgs e) { UpdateHover(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { UpdateHover(); base.OnMouseLeave(e); }
        protected override void OnResize(EventArgs e) { base.OnResize(e); DoLayout(); }

        protected override void OnClick(EventArgs e)
        {
            base.OnClick(e);
            if (ToggleRequested != null) ToggleRequested(this);
        }

        void DoLayout()
        {
            int h = Height;
            del.Location = new Point(Width - Ui.Dp(14) - del.Width, (h - del.Height) / 2);
            edit.Location = new Point(del.Left - Ui.Dp(2) - edit.Width, (h - edit.Height) / 2);
            toggle.Location = new Point(Ui.Dp(22), (h - toggle.Height) / 2);
            if (Kit == null) return;

            int pw = Ui.TextWidth(Kit.IP ?? "", Ui.Mono(11f)) + Ui.Dp(28), ph = Ui.Dp(30);
            pill = new Rectangle(edit.Left - Ui.Dp(12) - pw, (h - ph) / 2, pw, ph);
            if (Kit.Active)
            {
                int bw = Ui.TextWidth("ACTIVO", Ui.Semi(8f)) + Ui.Dp(22), bh = Ui.Dp(22);
                badge = new Rectangle(pill.Left - Ui.Dp(10) - bw, (h - bh) / 2, bw, bh);
            }
            else badge = Rectangle.Empty;
            int right = (Kit.Active ? badge.Left : pill.Left) - Ui.Dp(14);
            int left = toggle.Right + Ui.Dp(18);
            int w = Math.Max(Ui.Dp(40), right - left);
            nameRect = new Rectangle(left, Ui.Dp(15), w, Ui.Dp(26));
            subRect = new Rectangle(left, Ui.Dp(42), w, Ui.Dp(22));
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            Ui.Smooth(g);
            g.Clear(Ui.Bg);
            if (Kit == null) return;
            bool active = Kit.Active;

            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath p = Ui.Round(r, Ui.Dp(14)))
            {
                using (SolidBrush b = new SolidBrush(active ? Ui.GreenBg : Ui.Card)) g.FillPath(b, p);
                using (Pen pen = new Pen(active ? Ui.GreenBorder : (hover ? Ui.BorderHover : Ui.Border), active ? 1.5f : 1f))
                    g.DrawPath(pen, p);
            }

            TextRenderer.DrawText(g, Kit.Name, Ui.Semi(12.5f), nameRect, active ? Ui.GreenDark : Ui.Text, Ui.LeftText);
            int n = Kit.Domains.Count;
            string sub = n + (n == 1 ? " dominio" : " dominios") + (active ? "  ·  conectado" : "");
            TextRenderer.DrawText(g, sub, Ui.Regular(9f), subRect, Ui.Muted, Ui.LeftText);

            using (GraphicsPath p = Ui.Round(pill, pill.Height / 2))
            using (SolidBrush b = new SolidBrush(active ? Ui.GreenPill : Ui.Pill)) g.FillPath(b, p);
            TextRenderer.DrawText(g, Kit.IP, Ui.Mono(11f), pill, active ? Ui.GreenDark : Ui.Text, Ui.CenterText);

            if (active)
            {
                using (GraphicsPath p = Ui.Round(badge, badge.Height / 2))
                using (SolidBrush b = new SolidBrush(Ui.Green)) g.FillPath(b, p);
                TextRenderer.DrawText(g, "ACTIVO", Ui.Semi(8f), badge, Color.White, Ui.CenterText);
            }
        }
    }
}
