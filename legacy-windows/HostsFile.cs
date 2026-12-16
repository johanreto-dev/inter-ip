using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace InterIp
{
    public class Kit
    {
        public string Name;
        public string IP;
        public bool Active;
        public List<int> Index = new List<int>();      // lineas de entradas dentro del hosts
        public List<string> Domains = new List<string>();
    }

    /// <summary>
    /// Lee y modifica el archivo hosts. Un kit es una linea "#Nombre" seguida de lineas con IP
    /// (comentadas = inactivo, sin comentar = activo). Todo lo demas del archivo se respeta.
    /// </summary>
    public static class HostsFile
    {
        public static string FilePath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.System), @"drivers\etc\hosts");
        public static bool SkipDnsFlush = false;

        static readonly Regex EntryRx  = new Regex(@"^\s*(#?)(\d{1,3}(?:\.\d{1,3}){3})\s+\S");
        static readonly Regex DomainRx = new Regex(@"^\s*#?\d{1,3}(?:\.\d{1,3}){3}\s+(.*\S)\s*$");
        static readonly Regex HeaderRx = new Regex(@"^\s*#\s*(.*\S)\s*$");
        static readonly Regex IpLikeRx = new Regex(@"^\d{1,3}\.\d");
        static readonly Regex IpRx     = new Regex(@"^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$");

        // ---------- Archivo ----------

        public static List<string> ReadLines()
        {
            return new List<string>(File.ReadAllLines(FilePath));
        }

        static void WriteLines(IList<string> lines)
        {
            string[] arr = new string[lines.Count];
            lines.CopyTo(arr, 0);
            File.WriteAllLines(FilePath, arr, new UTF8Encoding(false));
        }

        static void Backup()
        {
            string bak = FilePath + ".inter-ip.bak";
            if (!File.Exists(bak)) File.Copy(FilePath, bak);
        }

        static void FlushDns()
        {
            if (SkipDnsFlush) return;
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo("ipconfig", "/flushdns");
                psi.CreateNoWindow = true;
                psi.UseShellExecute = false;
                using (Process p = Process.Start(psi)) { p.WaitForExit(5000); }
            }
            catch { /* no es critico */ }
        }

        // ---------- Lectura de kits ----------

        public static List<Kit> ParseKits(IList<string> lines)
        {
            List<Kit> kits = new List<Kit>();
            int i = 0;
            while (i < lines.Count)
            {
                string name = null;
                if (!EntryRx.IsMatch(lines[i]))
                {
                    Match hm = HeaderRx.Match(lines[i]);
                    if (hm.Success) name = hm.Groups[1].Value;
                }
                // El encabezado no debe parecer una IP (p. ej. "# 127.0.0.1 localhost" de Windows)
                bool isHeader = name != null && !IpLikeRx.IsMatch(name)
                                && i + 1 < lines.Count && EntryRx.IsMatch(lines[i + 1]);
                if (!isHeader) { i++; continue; }

                Kit kit = new Kit();
                kit.Name = name;
                int j = i + 1;
                while (j < lines.Count && EntryRx.IsMatch(lines[j]))
                {
                    Match em = EntryRx.Match(lines[j]);
                    if (kit.Index.Count == 0) kit.IP = em.Groups[2].Value;
                    if (em.Groups[1].Value == "") kit.Active = true;
                    Match dm = DomainRx.Match(lines[j]);
                    if (dm.Success) kit.Domains.Add(dm.Groups[1].Value);
                    kit.Index.Add(j);
                    j++;
                }
                kits.Add(kit);
                i = j;
            }
            return kits;
        }

        public static Kit FindKit(IList<string> lines, string name)
        {
            foreach (Kit k in ParseKits(lines)) if (k.Name == name) return k;
            return null;
        }

        // ---------- Activar / desactivar ----------

        static void SetState(List<string> lines, Kit kit, bool enable)
        {
            foreach (int k in kit.Index)
            {
                if (enable) lines[k] = Regex.Replace(lines[k], @"^(\s*)#", "$1");
                else        lines[k] = Regex.Replace(lines[k], @"^(\s*)(\d)", "$1#$2");
            }
        }

        public static void SetActive(string name, bool enable, bool exclusive)
        {
            Backup();
            List<string> lines = ReadLines();
            foreach (Kit kit in ParseKits(lines))
            {
                if (kit.Name == name) SetState(lines, kit, enable);
                else if (enable && exclusive) SetState(lines, kit, false);
            }
            WriteLines(lines);
            FlushDns();
        }

        // ---------- Agregar / editar / borrar ----------

        public static string CleanName(string name)
        {
            return Regex.Replace(name ?? "", @"^\s*#+\s*", "").Trim();
        }

        public static List<string> SplitDomains(string text)
        {
            List<string> res = new List<string>();
            foreach (string l in Regex.Split(text ?? "", @"\r?\n"))
            {
                string t = l.Trim();
                if (t.Length > 0) res.Add(t);
            }
            return res;
        }

        /// <summary>Devuelve null si los datos son validos o el mensaje de error.</summary>
        public static string Validate(string name, string ip, List<string> domains, List<string> lines, string ignoreName)
        {
            if (name.Length == 0) return "Escribe el nombre del kit.";
            if (IpLikeRx.IsMatch(name)) return "El nombre no puede empezar como una IP.";
            if (!IpRx.IsMatch(ip)) return "La IP no es valida (ej. 100.87.206.84).";
            if (domains.Count == 0) return "Escribe al menos un dominio.";
            if (name != ignoreName && FindKit(lines, name) != null) return "Ya existe un kit llamado '" + name + "'.";
            return null;
        }

        /// <summary>Dominios de los kits actuales, para precargar el formulario de un kit nuevo.</summary>
        public static string DomainTemplate()
        {
            List<Kit> kits = ParseKits(ReadLines());
            if (kits.Count == 0) return "";
            return string.Join("\r\n", kits[0].Domains.ToArray());
        }

        /// <summary>Agrega un kit al final (inactivo, salvo que se pida activarlo). Devuelve null o el error.</summary>
        public static string AddKit(string name, string ip, string domainsText, bool activate, bool exclusive)
        {
            name = CleanName(name);
            ip = (ip ?? "").Trim();
            List<string> domains = SplitDomains(domainsText);
            List<string> lines = ReadLines();
            string err = Validate(name, ip, domains, lines, null);
            if (err != null) return err;

            Backup();
            if (lines.Count > 0 && lines[lines.Count - 1].Trim().Length > 0) lines.Add("");
            lines.Add("#" + name);
            foreach (string d in domains) lines.Add("#" + ip + " " + d);
            WriteLines(lines);

            if (activate) SetActive(name, true, exclusive); else FlushDns();
            return null;
        }

        /// <summary>Cambia nombre, IP y dominios de un kit, conservando si estaba activo.</summary>
        public static string UpdateKit(string oldName, string name, string ip, string domainsText)
        {
            name = CleanName(name);
            ip = (ip ?? "").Trim();
            List<string> domains = SplitDomains(domainsText);
            List<string> lines = ReadLines();
            string err = Validate(name, ip, domains, lines, oldName);
            if (err != null) return err;
            Kit kit = FindKit(lines, oldName);
            if (kit == null) return "No se encontro el kit '" + oldName + "'. Pulsa Recargar.";

            Backup();
            string prefix = kit.Active ? "" : "#";
            List<string> block = new List<string>();
            block.Add("#" + name);
            foreach (string d in domains) block.Add(prefix + ip + " " + d);

            int first = kit.Index[0] - 1;
            int last = kit.Index[kit.Index.Count - 1];
            List<string> res = new List<string>();
            res.AddRange(lines.GetRange(0, first));
            res.AddRange(block);
            res.AddRange(lines.GetRange(last + 1, lines.Count - last - 1));
            WriteLines(res);
            FlushDns();
            return null;
        }

        /// <summary>Borra un kit completo (nombre + sus lineas). El resto del hosts queda intacto.</summary>
        public static string RemoveKit(string name)
        {
            List<string> lines = ReadLines();
            Kit kit = FindKit(lines, name);
            if (kit == null) return "No se encontro el kit '" + name + "'. Pulsa Recargar.";

            Backup();
            int first = kit.Index[0] - 1;
            int last = kit.Index[kit.Index.Count - 1];
            if (first > 0 && lines[first - 1].Trim().Length == 0) first--;   // evita acumular renglones vacios
            List<string> res = new List<string>();
            res.AddRange(lines.GetRange(0, first));
            res.AddRange(lines.GetRange(last + 1, lines.Count - last - 1));
            WriteLines(res);
            FlushDns();
            return null;
        }
    }
}
