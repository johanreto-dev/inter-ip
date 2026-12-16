using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;

namespace InterIp
{
    public class MainForm : Form
    {
        readonly HeaderPanel header = new HeaderPanel();
        readonly Panel toolbar = new Panel();
        readonly Panel list = new Panel();
        readonly Panel empty = new Panel();
        readonly Panel bottom = new Panel();
        readonly StatusLabel status = new StatusLabel();
        readonly ToggleSwitch exclusive = new ToggleSwitch();
        readonly ToolTip tips = new ToolTip();
        readonly Dictionary<string, KitCard> cards = new Dictionary<string, KitCard>();
        List<KitCard> order = new List<KitCard>();
        string countText = "";
        bool layouting;

        public MainForm()
        {
            AutoScaleMode = AutoScaleMode.None;
            Text = "Inter-IP";
            Font = Ui.Regular(10f);
            BackColor = Ui.Bg;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(Ui.Dp(760), Ui.Dp(600));
            MinimumSize = new Size(Ui.Dp(640) + (Width - ClientSize.Width), Ui.Dp(440) + (Height - ClientSize.Height));
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            // --- Encabezado
            header.Dock = DockStyle.Top;
            header.Height = Ui.Dp(100);

            // --- Barra de "Mis kits" + opcion de un solo kit
            toolbar.Dock = DockStyle.Top;
            toolbar.Height = Ui.Dp(58);
            toolbar.BackColor = Ui.Bg;
            toolbar.Paint += delegate(object s, PaintEventArgs e)
            {
                int pad = Ui.Dp(28);
                TextRenderer.DrawText(e.Graphics, "Mis kits", Ui.Semi(12f),
                    new Rectangle(pad, 0, Ui.Dp(120), toolbar.Height), Ui.Text, Ui.LeftText);
                int x = pad + Ui.TextWidth("Mis kits", Ui.Semi(12f)) + Ui.Dp(10);
                TextRenderer.DrawText(e.Graphics, countText, Ui.Regular(9.5f),
                    new Rectangle(x, 2, Ui.Dp(200), toolbar.Height), Ui.Muted, Ui.LeftText);
                string t = "Solo un kit a la vez";
                int tw = Ui.TextWidth(t, Ui.Regular(9.5f));
                TextRenderer.DrawText(e.Graphics, t, Ui.Regular(9.5f),
                    new Rectangle(exclusive.Left - tw - Ui.Dp(10), 0, tw, toolbar.Height), Ui.Muted, Ui.LeftText);
            };
            exclusive.Size = new Size(Ui.Dp(40), Ui.Dp(22));
            exclusive.AutoFlip = true;
            exclusive.SetOn(true, false);
            exclusive.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            exclusive.BackColor = Ui.Bg;
            exclusive.Location = new Point(toolbar.Width - Ui.Dp(28) - exclusive.Width, (toolbar.Height - exclusive.Height) / 2);
            toolbar.Resize += delegate
            {
                exclusive.Location = new Point(toolbar.Width - Ui.Dp(28) - exclusive.Width, (toolbar.Height - exclusive.Height) / 2);
                toolbar.Invalidate();
            };
            tips.SetToolTip(exclusive, "Al conectar un kit, los demás se desactivan solos");
            toolbar.Controls.Add(exclusive);

            // --- Lista de kits
            list.Dock = DockStyle.Fill;
            list.AutoScroll = true;
            list.BackColor = Ui.Bg;
            list.ClientSizeChanged += delegate { LayoutCards(); };

            // --- Estado vacio
            empty.Dock = DockStyle.Fill;
            empty.BackColor = Ui.Bg;
            empty.Visible = false;
            empty.Paint += PaintEmpty;
            FlatButton firstBtn = new FlatButton("Agregar mi primer kit", BtnStyle.Primary);
            firstBtn.Click += delegate { AddKit(); };
            empty.Controls.Add(firstBtn);
            empty.Resize += delegate
            {
                firstBtn.Location = new Point((empty.Width - firstBtn.Width) / 2, empty.Height / 2 + Ui.Dp(34));
                empty.Invalidate();
            };

            // --- Barra inferior
            bottom.Dock = DockStyle.Bottom;
            bottom.Height = Ui.Dp(72);
            bottom.BackColor = Color.White;
            bottom.Paint += delegate(object s, PaintEventArgs e)
            {
                using (Pen p = new Pen(Ui.Border)) e.Graphics.DrawLine(p, 0, 0, bottom.Width, 0);
            };
            FlatButton add = new FlatButton("+  Agregar kit", BtnStyle.Primary);
            FlatButton reload = new FlatButton("Recargar", BtnStyle.Secondary);
            FlatButton notepad = new FlatButton("Abrir hosts", BtnStyle.Ghost);
            notepad.BackColor = Color.White;
            int by = (bottom.Height - add.Height) / 2;
            add.Location = new Point(Ui.Dp(28), by);
            reload.Location = new Point(add.Right + Ui.Dp(10), by);
            notepad.Location = new Point(reload.Right + Ui.Dp(6), by);
            tips.SetToolTip(notepad, "Abre el archivo hosts en el Bloc de notas");
            add.Click += delegate { AddKit(); };
            reload.Click += delegate { RefreshList(false); Toast("Lista actualizada", 0); };
            notepad.Click += delegate { OpenNotepad(); };
            status.Height = Ui.Dp(28);
            status.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            status.Width = Ui.Dp(300);
            status.Location = new Point(bottom.Width - Ui.Dp(28) - status.Width, (bottom.Height - status.Height) / 2);
            bottom.Resize += delegate
            {
                status.Location = new Point(bottom.Width - Ui.Dp(28) - status.Width, (bottom.Height - status.Height) / 2);
            };
            bottom.Controls.Add(add); bottom.Controls.Add(reload); bottom.Controls.Add(notepad);
            bottom.Controls.Add(status);

            // El ultimo que se agrega se acomoda primero (arriba/abajo); Fill va primero.
            Controls.Add(list);
            Controls.Add(empty);
            Controls.Add(toolbar);
            Controls.Add(header);
            Controls.Add(bottom);

            RefreshList(false);
        }

        // ---------------------------------------------------------------- Lista

        void PaintEmpty(object s, PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            int cx = empty.Width / 2, cy = empty.Height / 2 - Ui.Dp(60);
            Ui.Smooth(g);
            Rectangle circle = new Rectangle(cx - Ui.Dp(36), cy - Ui.Dp(36), Ui.Dp(72), Ui.Dp(72));
            using (SolidBrush b = new SolidBrush(Ui.C("#DBEAFE"))) g.FillEllipse(b, circle);
            TextRenderer.DrawText(g, Ui.HasMdl2 ? "" : "+", Ui.HasMdl2 ? Ui.Icons(24f) : Ui.Semi(24f),
                circle, Ui.Accent, Ui.CenterText);
            TextRenderer.DrawText(g, "Todavía no tienes kits", Ui.Semi(14f),
                new Rectangle(0, cy + Ui.Dp(46), empty.Width, Ui.Dp(30)), Ui.Text, Ui.CenterText);
            TextRenderer.DrawText(g, "Agrega el primero con su IP y dominios, y actívalo con un clic.", Ui.Regular(10f),
                new Rectangle(0, cy + Ui.Dp(78), empty.Width, Ui.Dp(26)), Ui.Muted, Ui.CenterText);
        }

        KitCard NewCard()
        {
            KitCard c = new KitCard(tips);
            c.ToggleRequested += ToggleKit;
            c.EditRequested += EditKit;
            c.DeleteRequested += DeleteKit;
            return c;
        }

        public void RefreshList(bool animate)
        {
            List<Kit> kits;
            try { kits = HostsFile.ParseKits(HostsFile.ReadLines()); }
            catch (Exception ex) { Toast("No se pudo leer el hosts: " + ex.Message, 2); return; }

            List<KitCard> newOrder = new List<KitCard>();
            HashSet<string> seen = new HashSet<string>();
            int activeCount = 0;
            string activeName = null;
            foreach (Kit kit in kits)
            {
                if (!seen.Add(kit.Name)) continue;
                if (kit.Active) { activeCount++; activeName = kit.Name; }
                KitCard c;
                if (!cards.TryGetValue(kit.Name, out c))
                {
                    c = NewCard();
                    cards[kit.Name] = c;
                    c.Bind(kit, false);
                    list.Controls.Add(c);
                }
                else c.Bind(kit, animate);
                newOrder.Add(c);
            }
            foreach (string key in new List<string>(cards.Keys))
            {
                if (seen.Contains(key)) continue;
                list.Controls.Remove(cards[key]);
                cards[key].Dispose();
                cards.Remove(key);
            }
            order = newOrder;
            LayoutCards();

            bool none = kits.Count == 0;
            empty.Visible = none;
            list.Visible = !none;
            countText = kits.Count == 1 ? "1 kit" : kits.Count + " kits";
            header.Connected = activeCount > 0;
            header.StatusText = activeCount == 0 ? "Ningún kit conectado"
                              : activeCount == 1 ? "Conectado a " + activeName
                              : activeCount + " kits activos";
            header.Invalidate();
            toolbar.Invalidate();
        }

        void LayoutCards()
        {
            if (layouting) return;
            layouting = true;
            try
            {
                int pad = Ui.Dp(28), gap = Ui.Dp(10), h = Ui.Dp(80), y = Ui.Dp(4);
                int w = list.ClientSize.Width - pad * 2;
                int off = list.AutoScrollPosition.Y;
                foreach (KitCard c in order)
                {
                    c.SetBounds(pad, y + off, Math.Max(Ui.Dp(300), w), h);
                    y += h + gap;
                }
                list.AutoScrollMinSize = new Size(0, y + Ui.Dp(8));
            }
            finally { layouting = false; }
        }

        void Toast(string msg, int kind) { status.Show(msg, kind); }

        // ---------------------------------------------------------------- Acciones

        void ToggleKit(KitCard card)
        {
            string name = card.Kit.Name;
            bool target = !card.Kit.Active;
            try { HostsFile.SetActive(name, target, exclusive.On); }
            catch (Exception ex)
            {
                PromptDialog.Error(this, "No se pudo guardar el hosts", ex.Message);
                RefreshList(false);
                Toast("Error al guardar", 2);
                return;
            }
            RefreshList(true);
            Toast(target ? "Conectado a " + name : name + " desactivado", target ? 1 : 0);
        }

        void AddKit()
        {
            using (KitDialog d = new KitDialog(null, exclusive.On))
            {
                if (d.ShowDialog(this) != DialogResult.OK) return;
                RefreshList(false);
                Toast("Kit agregado: " + d.Saved, 1);
            }
        }

        void EditKit(KitCard card)
        {
            Kit kit;
            try { kit = HostsFile.FindKit(HostsFile.ReadLines(), card.Kit.Name); }
            catch (Exception ex) { Toast("No se pudo leer el hosts: " + ex.Message, 2); return; }
            if (kit == null) { RefreshList(false); Toast("Ese kit ya no existe", 2); return; }
            using (KitDialog d = new KitDialog(kit, exclusive.On))
            {
                if (d.ShowDialog(this) != DialogResult.OK) return;
                RefreshList(false);
                Toast("Kit actualizado: " + d.Saved, 1);
            }
        }

        void DeleteKit(KitCard card)
        {
            string name = card.Kit.Name;
            int n = card.Kit.Domains.Count;
            string body = "Se quitará «" + name + "» (" + card.Kit.IP + ") y sus " + n +
                          (n == 1 ? " dominio" : " dominios") + " del archivo hosts.\r\n\r\n" +
                          "Tu hosts original queda respaldado en hosts.inter-ip.bak.";
            if (!PromptDialog.Confirm(this, "¿Seguro que quieres borrar este kit?", body, "Sí, borrar", "Cancelar")) return;
            try
            {
                string err = HostsFile.RemoveKit(name);
                RefreshList(false);
                if (err != null) Toast(err, 2); else Toast("Kit borrado: " + name, 0);
            }
            catch (Exception ex) { PromptDialog.Error(this, "No se pudo borrar el kit", ex.Message); }
        }

        void OpenNotepad()
        {
            try { System.Diagnostics.Process.Start("notepad.exe", "\"" + HostsFile.FilePath + "\""); }
            catch (Exception ex) { Toast("No se pudo abrir el Bloc de notas: " + ex.Message, 2); }
        }

        // ---------------------------------------------------------------- Pruebas

        public void ShotAndClose(string path)
        {
            Shown += delegate
            {
                Timer t = new Timer();
                t.Interval = 500;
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

    static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            string shot = null, dialog = null;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--hosts" && i + 1 < args.Length) { HostsFile.FilePath = args[++i]; HostsFile.SkipDnsFlush = true; }
                else if (args[i] == "--shot" && i + 1 < args.Length) shot = args[++i];
                else if (args[i] == "--dialog" && i + 1 < args.Length) dialog = args[++i];
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Ui.Init();
            Application.ThreadException += delegate(object s, System.Threading.ThreadExceptionEventArgs e)
            {
                MessageBox.Show(e.Exception.Message, "Inter-IP", MessageBoxButtons.OK, MessageBoxIcon.Error);
            };

            try { HostsFile.ReadLines(); }
            catch (Exception ex)
            {
                MessageBox.Show("No se pudo leer el archivo hosts:\r\n" + HostsFile.FilePath + "\r\n\r\n" + ex.Message,
                    "Inter-IP", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }

            // Modo de prueba: captura un dialogo y sale
            if (dialog != null && shot != null)
            {
                BaseDialog d;
                if (dialog == "add") d = new KitDialog(null, true);
                else if (dialog == "edit") d = new KitDialog(HostsFile.ParseKits(HostsFile.ReadLines())[0], true);
                else d = new PromptDialog("¿Seguro que quieres borrar este kit?",
                    "Se quitará «CRFA Antioquia» (100.87.206.84) y sus 3 dominios del archivo hosts.\r\n\r\nTu hosts original queda respaldado en hosts.inter-ip.bak.",
                    "Sí, borrar", "Cancelar", true);
                d.StartPosition = FormStartPosition.CenterScreen;
                d.ShotAndClose(shot);
                d.ShowDialog();
                return 0;
            }

            MainForm f = new MainForm();
            if (shot != null) f.ShotAndClose(shot);
            Application.Run(f);
            return 0;
        }
    }
}
