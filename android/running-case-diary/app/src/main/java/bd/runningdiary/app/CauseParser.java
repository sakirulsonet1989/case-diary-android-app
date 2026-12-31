package bd.runningdiary.app;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads one High Court Division bench's printable cause list (cause_list_print_without_result.php).
 * Plain Java, no Android, so it can be tested on a computer.
 */
final class CauseParser {
    static final class Row {
        String sl = "", type = "", no = "", suffix = "", year = "", note = "", parties = "", section = "", tender = "", tenderYear = "";
        boolean with;   // a matter listed together with the serial above it
    }
    static final class Bench { String judges = "", court = "", date = ""; boolean notFinal; List<Row> rows = new ArrayList<>(); }

    private static final Pattern ROW = Pattern.compile("<tr([^>]*)>(.*?)</tr>", Pattern.DOTALL | Pattern.CASE_INSENSITIVE);
    private static final Pattern CELL = Pattern.compile("<td[^>]*>(.*?)</td>", Pattern.DOTALL | Pattern.CASE_INSENSITIVE);
    private static final Pattern HEAD = Pattern.compile("class=['\"]bottom_head['\"][^>]*>(.*?)</td>", Pattern.DOTALL | Pattern.CASE_INSENSITIVE);
    private static final Pattern TENDER = Pattern.compile("Tender\\s*No\\.?\\s*:?\\s*(\\d{1,7})\\s*/\\s*(\\d{4})", Pattern.CASE_INSENSITIVE);
    private static final Pattern NUM = Pattern.compile("^(\\d{1,7})\\s*(\\([^)]*\\)+)?\\s*/\\s*(\\d{4})");
    private static final Pattern JUDGES = Pattern.compile("<b>\\s*(Justice.*?)</b>", Pattern.DOTALL);
    private static final Pattern COURT = Pattern.compile("<!--Cause List of -->\\s*\\[([^\\]]*)\\]");
    private static final Pattern DATE = Pattern.compile("Date\\s*:\\s*(\\d{2}/\\d{2}/\\d{4})");
    /** "arising out of First Miscellaneous Appeal Tender No. 94 of 2025", "Writ Petition No. 12 of 2024" */
    private static final Pattern REF = Pattern.compile("([A-Z][A-Za-z.()]*(?:\\s+[A-Za-z.()]+){0,5}?)\\s+Nos?\\.?\\s*(\\d{1,7})\\s*(?:of|/)\\s*(\\d{4})");

    static String clean(String s) {
        String t = s.replaceAll("(?i)<br\\s*/?>", "\n").replaceAll("<!--.*?-->", " ").replaceAll("<[^>]+>", " ")
                .replace("&nbsp;", " ").replace("&amp;", "&").replace("&quot;", "\"").replace("&#39;", "'").replace("&lt;", "<").replace("&gt;", ">");
        StringBuilder b = new StringBuilder();
        for (String line : t.split("\n")) { String x = line.replaceAll("[ \\t\\u00a0]+", " ").trim(); if (!x.isEmpty()) b.append(x).append('\n'); }
        return b.toString().trim();
    }

    static Bench parse(String html) {
        Bench b = new Bench();
        Matcher m = JUDGES.matcher(html); if (m.find()) b.judges = clean(m.group(1)).replace("\n", " ").replaceAll("\\s+", " ");
        m = COURT.matcher(html); if (m.find()) b.court = m.group(1).replaceAll("\\s+", " ").trim();
        m = DATE.matcher(html); if (m.find()) b.date = m.group(1);
        b.notFinal = html.contains("not yet final");
        Matcher rm = ROW.matcher(html);
        String section = "", lastSl = "";
        while (rm.find()) {
            String body = rm.group(2);
            Matcher hm = HEAD.matcher(body);
            if (hm.find()) { section = clean(hm.group(1)).replace("\n", " "); continue; }
            if (!rm.group(1).contains("valign=\"middle\"")) continue;
            List<String> cells = new ArrayList<>();
            Matcher cm = CELL.matcher(body);
            while (cm.find()) cells.add(cm.group(1));
            if (cells.size() < 3) continue;
            String[] lines = clean(cells.get(1)).split("\n");
            if (lines.length < 2) continue;
            Matcher nm = NUM.matcher(lines[1].trim());
            boolean inRe = lines[0].trim().equalsIgnoreCase("In re");
            if (!nm.find() && !inRe) continue;
            Row r = new Row();
            r.type = lines[0].replaceAll("\\s+", " ").trim();
            int from = 1;
            if (!inRe) {
                r.no = nm.group(1).replaceFirst("^0+(?=\\d)", "");
                r.suffix = nm.group(2) == null ? "" : nm.group(2);
                r.year = nm.group(3);
                from = 2;
            }
            StringBuilder note = new StringBuilder();
            for (int i = from; i < lines.length; i++) note.append(note.length() > 0 ? " " : "").append(lines[i]);
            Matcher tm = TENDER.matcher(note);
            if (tm.find()) { r.tender = tm.group(1).replaceFirst("^0+(?=\\d)", ""); r.tenderYear = tm.group(2); }
            else if (key(r.type).endsWith("tender") && !r.no.isEmpty()) { r.tender = r.no; r.tenderYear = r.year; }
            r.note = note.toString();
            String sl = clean(cells.get(0)).replaceAll("\\s+", " ");
            if (sl.isEmpty()) { r.sl = lastSl; r.with = true; } else { r.sl = sl; lastSl = sl; }
            r.parties = clean(cells.get(2)).replaceAll("\\[Adv[^\\]]*\\]?", " ").replace("\n", " ").replaceAll("\\s+", " ")
                    .replaceAll("(?i) vs ", " -Vs- ").trim();
            r.section = section;
            b.rows.add(r);
        }
        return b;
    }

    /** "Criminal Miscellaneous Case" and "Criminal Misc" -> "crlmisc"; "First Misc. Appeal Tender" -> "firstmiscappealtender" */
    static String key(String type) {
        String t = type == null ? "" : type.toLowerCase(Locale.ROOT);
        t = t.replace("miscellaneous", "misc").replace("criminal", "crl").replaceAll("[^a-z]", "");
        if (t.endsWith("case")) t = t.substring(0, t.length() - 4);
        return t.replace("crlmisccase", "crlmisc");
    }

    static String digits(String s) { return s == null ? "" : s.replaceAll("\\D", "").replaceFirst("^0+(?=\\d)", ""); }

    /** Case numbers named in the note under a number, e.g. "arising out of First Miscellaneous Appeal Tender No. 94 of 2025". */
    static List<String> refs(String note) {
        List<String> out = new ArrayList<>();
        Matcher m = REF.matcher(note == null ? "" : note);
        while (m.find()) {
            String t = m.group(1).replaceFirst("(?i)^.*\\b(arising out of|with|in)\\s+", "");
            out.add(key(t) + "|" + m.group(2).replaceFirst("^0+(?=\\d)", "") + "|" + m.group(3));
        }
        return out;
    }

    /** "listed" when the row is the watched number, "connected" when the row names it in its note, "name" on a party match. */
    static String match(Row r, String wType, String wNo, String wSuffix, String wYear, String wTender, String wTenderYear, String wParty) {
        String wk = key(wType), wn = digits(wNo), wy = wYear == null ? "" : wYear.trim();
        String wt = digits(wTender), wty = wTenderYear == null ? "" : wTenderYear.trim();
        if (!wt.isEmpty() && wt.equals(r.tender) && wty.equals(r.tenderYear)) {
            // "In re" rows carry no type; a typed tender row must be of the same kind when the kind is known
            String rk = key(r.type);
            if (r.type.equalsIgnoreCase("In re") || wk.isEmpty() || rk.equals(wk + "tender") || rk.equals(wk)) return "tender";
        }
        if (!wt.isEmpty() && (refs(r.note).contains(wk + "tender|" + wt + "|" + wty))) return "connected";
        if (!wn.isEmpty()) {
            if (wn.equals(r.no) && wy.equals(r.year) && wk.equals(key(r.type))) {
                String ws = wSuffix == null ? "" : wSuffix.toLowerCase(Locale.ROOT).replaceAll("[^a-z]", "");
                String rs = r.suffix.toLowerCase(Locale.ROOT).replaceAll("[^a-z]", "");
                if (ws.isEmpty() || rs.isEmpty() || ws.equals(rs)) return "listed";
            }
            if (refs(r.note).contains(wk + "|" + wn + "|" + wy)) return "connected";
            return null;
        }
        if (!wt.isEmpty()) return null;
        String party = wParty == null ? "" : wParty.trim().toLowerCase(Locale.ROOT);
        if (party.length() >= 8 && r.parties.toLowerCase(Locale.ROOT).contains(party)) return "name";
        return null;
    }

    /** Bench links on the day's bench list page: {court_id, bench_id, court name}. */
    static List<String[]> benches(String html, String ddmmyyyy) {
        List<String[]> out = new ArrayList<>();
        Matcher m = Pattern.compile("court_id=(\\d+)&date1=" + Pattern.quote(ddmmyyyy) + "&bench_id=(\\d+)'>\\s*([^<]*?)\\s*</a>").matcher(html);
        java.util.Set<String> seen = new java.util.HashSet<>();
        while (m.find()) {
            String name = m.group(3).trim();
            if (name.equalsIgnoreCase("Printable View") || name.isEmpty()) continue;
            if (seen.add(m.group(1) + "|" + m.group(2))) out.add(new String[]{m.group(1), m.group(2), name});
        }
        // some days list only the printable links
        if (out.isEmpty()) {
            Matcher p = Pattern.compile("cause_list_print_without_result\\.php\\?court_id=(\\d+)&date1=" + Pattern.quote(ddmmyyyy) + "&bench_id=(\\d+)").matcher(html);
            while (p.find()) if (seen.add(p.group(1) + "|" + p.group(2))) out.add(new String[]{p.group(1), p.group(2), ""});
        }
        return out;
    }

    private CauseParser() { }
}
