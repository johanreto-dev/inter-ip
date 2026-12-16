using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace InterIp
{
    /// <summary>Base comun de los cuadros de dialogo: fondo blanco, sin barra de herramientas, centrado.</summary>
    public class BaseDialog : Form
    {
        public BaseDialog()
        {
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterParent;
            MaximizeBox = false; MinimizeBox = false; ShowInTaskbar = false;
            BackColor = Color.White;
            Font = Ui.Regular(10f);
            KeyPreview = true;
        }

        protected Label MakeLabel(string text, int x, int y, int w, int h, Font font, Color color)
        {
            Label l = new Label();
            l.Text = text; l.Font = font; l.ForeColor = color; l.BackColor = Color.Transparent;
            l.SetBounds(Ui.Dp(x), Ui.Dp(y), Ui.Dp(w), Ui.Dp(h));
            l.AutoSize = false;
            return l;
        }

        /// <summary>Para pruebas: guarda una captura de la ventana y la cierra.</summary>
        public void ShotAndClose(string path)
        {
            Shown += delegate
            {
                Timer t = new Timer();
                t.Interval = 400;
                t.Tick += delegate
                {
                    t.Stop();
                    Bitmap bmp = new Bitmap(Width, Height);
                    DrawToBitmap(bmp, new Rectangle(0, 0, Width, Height));
                    bmp.Save(path);
                    Close();
                };
                t.Start();
            };
        }
    }

    // ------------------------------------------------------------------ Agregar / editar kit

    public class KitDialog : BaseDialog
    {
        readonly Kit existing;
        readonly bool exclusive;
        readonly TextBox tName = new TextBox();
        readonly TextBox tIp = new TextBox();
        readonly TextBox tDom = new TextBox();
        readonly ToggleSwitch tAct = new ToggleSwitch();
        readonly Label err;
        public string Saved;

        public KitDialog(Kit existing, bool exclusive)
        {
            this.existing = existing;
            this.exclusive = exclusive;
            bool editing = existing != null;
            Text = editing ? "Editar kit" : "Nuevo kit";
            ClientSize = new Size(Ui.Dp(520), Ui.Dp(editing ? 462 : 516));

            Controls.Add(MakeLabel(editing ? "Editar kit" : "Nuevo kit", 28, 22, 460, 34, Ui.Semi(16f), Ui.Text));
            Controls.Add(MakeLabel(editing ? "Cambia el nombre, la IP o los dominios. Seguirá activo o inactivo como estaba."
                                           : "Se agrega al final del hosts. Puedes activarlo ahora o después.",
                                   28, 56, 470, 22, Ui.Regular(9.5f), Ui.Muted));

            int y = 92;
            Controls.Add(MakeLabel("Nombre del kit", 28, y, 300, 20, Ui.Semi(9f), Ui.Text));
            StyleBox(tName, 28, y + 24, 464, false);
            y += 70;
            Controls.Add(MakeLabel("Dirección IP", 28, y, 300, 20, Ui.Semi(9f), Ui.Text));
            StyleBox(tIp, 28, y + 24, 220, false);
            tIp.Font = Ui.Mono(12.5f);   // misma altura que el campo de nombre
            y += 70;
            Controls.Add(MakeLabel("Dominios", 28, y, 300, 20, Ui.Semi(9f), Ui.Text));
            StyleBox(tDom, 28, y + 24, 464, true);
            tDom.Height = Ui.Dp(122);
            tDom.Font = Ui.Mono(10f);
            Controls.Add(MakeLabel("Una línea del hosts por renglón; varios dominios separados por espacio.",
                                   28, y + 152, 470, 20, Ui.Regular(8.5f), Ui.Muted));
            y += 182;

            if (editing)
            {
                tName.Text = existing.Name;
                tIp.Text = existing.IP;
                tDom.Text = string.Join("\r\n", existing.Domains.ToArray());
            }
            else
            {
                try { tDom.Text = HostsFile.DomainTemplate(); } catch { }
                tAct.Location = new Point(Ui.Dp(28), Ui.Dp(y + 4));
                Controls.Add(tAct);
                tAct.AutoFlip = true;
                Controls.Add(MakeLabel("Activar este kit al guardar", 84, y + 4, 300, 26, Ui.Regular(10f), Ui.Text));
                y += 42;
            }

            err = MakeLabel("", 28, y, 464, 22, Ui.Regular(9.5f), Ui.Red);
            Controls.Add(err);

            FlatButton cancel = new FlatButton("Cancelar", BtnStyle.Secondary);
            FlatButton ok = new FlatButton(editing ? "Guardar cambios" : "Guardar kit", BtnStyle.Primary);
            int by = Ui.Dp(y + 30);
            ok.Location = new Point(Ui.Dp(492) - ok.Width, by);
            cancel.Location = new Point(ok.Left - Ui.Dp(10) - cancel.Width, by);
            cancel.Click += delegate { DialogResult = DialogResult.Cancel; };
            ok.Click += delegate { Save(); };
            Controls.Add(ok); Controls.Add(cancel);

            ClientSize = new Size(ClientSize.Width, by + ok.Height + Ui.Dp(26));

            KeyDown += delegate(object s, KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Escape) DialogResult = DialogResult.Cancel;
                else if (e.KeyCode == Keys.Enter && !tDom.Focused) { e.SuppressKeyPress = true; Save(); }
            };
        }

        void StyleBox(TextBox t, int x, int y, int w, bool multiline)
        {
            t.BorderStyle = BorderStyle.FixedSingle;
            t.Font = Ui.Regular(10.5f);
            t.BackColor = Ui.C("#F9FAFB");
            t.ForeColor = Ui.Text;
            t.Location = new Point(Ui.Dp(x), Ui.Dp(y));
            t.Width = Ui.Dp(w);
            if (multiline) { t.Multiline = true; t.AcceptsReturn = true; t.ScrollBars = ScrollBars.Vertical; }
            Controls.Add(t);
        }

        void Save()
        {
            try
            {
                string res = existing != null
                    ? HostsFile.UpdateKit(existing.Name, tName.Text, tIp.Text, tDom.Text)
                    : HostsFile.AddKit(tName.Text, tIp.Text, tDom.Text, tAct.On, exclusive);
                if (res != null) { err.Text = res; return; }
                Saved = HostsFile.CleanName(tName.Text);
                DialogResult = DialogResult.OK;
            }
            catch (Exception ex) { err.Text = "No se pudo guardar: " + ex.Message; }
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            tName.Focus();
            tName.SelectAll();
        }
    }

    // ------------------------------------------------------------------ Confirmacion / aviso

    public class PromptDialog : BaseDialog
    {
        readonly bool danger;
        readonly Rectangle iconRect;

        public PromptDialog(string title, string body, string okText, string cancelText, bool danger)
        {
            this.danger = danger;
            Text = title;
            ClientSize = new Size(Ui.Dp(480), Ui.Dp(236));
            iconRect = new Rectangle(Ui.Dp(30), Ui.Dp(30), Ui.Dp(54), Ui.Dp(54));

            Controls.Add(MakeLabel(title, 104, 30, 350, 30, Ui.Semi(13.5f), Ui.Text));
            Label b = MakeLabel(body, 104, 66, 350, 100, Ui.Regular(10f), Ui.Muted);
            Controls.Add(b);

            FlatButton ok = new FlatButton(okText, danger ? BtnStyle.Danger : BtnStyle.Primary);
            int by = Ui.Dp(236) - Ui.Dp(24) - ok.Height;
            ok.Location = new Point(Ui.Dp(456) - ok.Width, by);
            ok.Click += delegate { DialogResult = DialogResult.OK; };
            Controls.Add(ok);

            FlatButton cancel = null;
            if (cancelText != null)
            {
                cancel = new FlatButton(cancelText, BtnStyle.Secondary);
                cancel.Location = new Point(ok.Left - Ui.Dp(10) - cancel.Width, by);
                cancel.Click += delegate { DialogResult = DialogResult.Cancel; };
                Controls.Add(cancel);
            }

            // Por seguridad, Enter y Esc eligen la opcion que NO borra.
            KeyDown += delegate(object s, KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Escape || (e.KeyCode == Keys.Enter && cancelText != null))
                    DialogResult = DialogResult.Cancel;
                else if (e.KeyCode == Keys.Enter) DialogResult = DialogResult.OK;
            };
            if (cancel != null) Shown += delegate { cancel.Focus(); };
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            Graphics g = e.Graphics;
            Ui.Smooth(g);
            using (SolidBrush br = new SolidBrush(danger ? Ui.RedBg : Ui.C("#DBEAFE")))
                g.FillEllipse(br, iconRect);
            string glyph = danger ? "" : "";
            string fallback = danger ? "✕" : "i";
            Font f = Ui.HasMdl2 ? Ui.Icons(18f) : Ui.Semi(18f);
            TextRenderer.DrawText(g, Ui.HasMdl2 ? glyph : fallback, f, iconRect,
                danger ? Ui.Red : Ui.Accent, Ui.CenterText);
        }

        public static bool Confirm(IWin32Window owner, string title, string body, string okText, string cancelText)
        {
            using (PromptDialog d = new PromptDialog(title, body, okText, cancelText, true))
                return d.ShowDialog(owner) == DialogResult.OK;
        }

        public static void Error(IWin32Window owner, string title, string body)
        {
            using (PromptDialog d = new PromptDialog(title, body, "Entendido", null, true))
                d.ShowDialog(owner);
        }
    }
}
