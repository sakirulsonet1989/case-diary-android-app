package bd.casediary.app;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Reads the printable cause list page of the Supreme Court website (cause_list_print_app.php). Plain Java, no Android. */
final class ChamberParser {
    static final class Row {
        String sl = "", type = "", no = "", year = "", note = "", parties = "", advocates = "", result = "", bench = "", time = "";
    }

    private static final Pattern ROW = Pattern.compile("<tr[^>]*valign=\"middle\"[^>]*>(.*?)</tr>", Pattern.DOTALL | Pattern.CASE_INSENSITIVE);
    private static final Pattern CELL = Pattern.compile("<td[^>]*>(.*?)</td>", Pattern.DOTALL | Pattern.CASE_INSENSITIVE);
    private static final Pattern CASE = Pattern.compile("^\\s*([A-Za-z][A-Za-z().\\s]*?)\\s*\\n\\s*(\\d{1,6})\\s*/\\s*(\\d{4})", Pattern.DOTALL);
    private static final Pattern NONUM = Pattern.compile("^\\s*No Number\\s*\\n", Pattern.CASE_INSENSITIVE);
    private static final Pattern NOTE = Pattern.compile("<u>\\s*<font[^>]*>\\s*<strong>(.*?)</strong>", Pattern.DOTALL | Pattern.CASE_INSENSITIVE);
    private static final Pattern BENCH = Pattern.compile("BENCH\\s*:\\s*([^<]+)<", Pattern.CASE_INSENSITIVE);
    private static final Pattern TIME = Pattern.compile(">\\s*(At\\s+[0-9:.]+\\s*[AP]\\.?\\s*M\\.?)\\s*<", Pattern.CASE_INSENSITIVE);
    private static final Pattern TITLE = Pattern.compile("CAUSE LIST FOR ([^<]+)<", Pattern.CASE_INSENSITIVE);

    static boolean empty(String html) { return html.contains("No Record Found") || !html.contains("valign=\"middle\""); }

    static String title(String html) { Matcher m = TITLE.matcher(html); return m.find() ? clean(m.group(1)) : ""; }

    static String clean(String s) {
        String t = s.replaceAll("(?i)<br\\s*/?>", "\n").replaceAll("<[^>]+>", " ")
                .replace("&nbsp;", " ").replace("&amp;", "&").replace("&quot;", "\"").replace("&#39;", "'").replace("&lt;", "<").replace("&gt;", ">");
        StringBuilder b = new StringBuilder();
        for (String line : t.split("\n")) { String x = line.replaceAll("[ \\t\\u00a0]+", " ").trim(); if (!x.isEmpty()) b.append(x).append('\n'); }
        return b.toString().trim();
    }

    static List<Row> parse(String html) {
        List<Row> out = new ArrayList<>();
        // walk the page in order so each row gets the bench and time printed above it
        Matcher rm = ROW.matcher(html);
        int last = 0; String bench = "", time = "";
        while (rm.find()) {
            String before = html.substring(last, rm.start());
            Matcher bm = BENCH.matcher(before); while (bm.find()) bench = clean(bm.group(1));
            Matcher tm = TIME.matcher(before); while (tm.find()) time = clean(tm.group(1));
            last = rm.end();
            List<String> cells = new ArrayList<>();
            Matcher cm = CELL.matcher(rm.group(1));
            while (cm.find()) cells.add(cm.group(1));
            if (cells.size() < 3) continue;
            String caseCell = clean(cells.get(1));
            Matcher k = CASE.matcher(caseCell + "\n");
            boolean numbered = k.find();
            if (!numbered && !NONUM.matcher(caseCell + "\n").find()) continue;
            Row r = new Row();
            Matcher nm = NOTE.matcher(cells.get(1)); if (nm.find()) r.note = clean(nm.group(1)).replace("\n", " ");
            r.sl = clean(cells.get(0)).replaceAll("\\s+", " ");
            if (numbered) {
                r.type = k.group(1).replaceAll("\\s+", " ").trim();
                r.no = k.group(2).replaceFirst("^0+(?=\\d)", "");
                r.year = k.group(3);
            } else r.type = "No Number";
            r.parties = clean(cells.get(2)).replace("\n", " ").replaceAll("\\s+", " ").replaceAll("(?i) Vs\\. ", " -Vs- ").trim();
            if (cells.size() > 3) r.advocates = clean(cells.get(3)).replace("\n", "; ");
            if (cells.size() > 4) r.result = clean(cells.get(4)).replace("\n", " ");
            r.bench = bench; r.time = time;
            out.add(r);
        }
        return out;
    }

    /** Case numbers named in a note: "With Crl.P. Nos. 4691-4693/25 and Crl.P. No. 4820/25", "Arising out of C.M.P. No. 1210/2026".
        Returns entries "key|number|year". */
    static List<String> noteCases(String note) {
        List<String> out = new ArrayList<>();
        if (note == null || note.isEmpty()) return out;
        Matcher m = Pattern.compile("(Crl\\.?\\s*R\\.?\\s*P|Crl\\.?\\s*M\\.?\\s*P|Crl\\.?\\s*P|Crl\\.?\\s*A|C\\.?\\s*R\\.?\\s*P|C\\.?\\s*M\\.?\\s*P|C\\.?\\s*P|C\\.?\\s*A|J\\.?\\s*P|J\\.?\\s*A)\\.?\\s*Nos?\\.?\\s*([0-9][0-9,\\s\\-\\u2013and&]*?)\\s*/\\s*(\\d{2,4})", Pattern.CASE_INSENSITIVE).matcher(note);
        while (m.find()) {
            String ab = m.group(1).toLowerCase().replaceAll("[^a-z]", "");
            String k;
            switch (ab) {
                case "crlrp": k = "crlreviewpetition"; break;
                case "crlmp": k = "crlmiscpetition"; break;
                case "crlp": k = "crlpetition"; break;
                case "crla": k = "crlappeal"; break;
                case "crp": k = "civilreviewpetition"; break;
                case "cmp": k = "civilmiscpetition"; break;
                case "cp": k = "civilpetition"; break;
                case "ca": k = "civilappeal"; break;
                case "jp": k = "jailpetition"; break;
                default: k = "jailappeal";
            }
            String y = m.group(3); if (y.length() == 2) y = "20" + y;
            for (String part : m.group(2).split("\\s*(,|and|&)\\s*")) {
                String[] r = part.trim().split("\\s*[\\-\\u2013]\\s*");
                try {
                    if (r.length == 2) { int a = Integer.parseInt(r[0]), b = Integer.parseInt(r[1]); if (b >= a && b - a <= 200) for (int n = a; n <= b; n++) out.add(k + "|" + n + "|" + y); }
                    else if (!r[0].isEmpty()) out.add(k + "|" + Integer.parseInt(r[0]) + "|" + y);
                } catch (NumberFormatException ignored) { }
            }
        }
        return out;
    }

    /** How a row matches a watched case: "listed", "connected", "name", or null. */
    static String match(Row r, String wType, String wNo, String wYear, String wParty) {
        String wk = key(wType), wn = wNo == null ? "" : wNo.replaceFirst("^0+(?=\\d)", ""), wy = wYear == null ? "" : wYear;
        if (!wn.isEmpty() && !r.no.isEmpty() && wn.equals(r.no) && wy.equals(r.year) && wk.equals(key(r.type))) return "listed";
        if (!wn.isEmpty() && noteCases(r.note).contains(wk + "|" + wn + "|" + wy)) return "connected";
        String party = wParty == null ? "" : wParty.trim().toLowerCase(java.util.Locale.ROOT);
        if (wn.isEmpty() && r.no.isEmpty() && party.length() >= 6 && r.parties.toLowerCase(java.util.Locale.ROOT).contains(party)) return "name";
        return null;
    }

    /** "Civil Misc. Petition", "civil miscellaneous petition" -> "civilmiscpetition" */
    static String key(String type) {
        String t = type == null ? "" : type.toLowerCase();
        t = t.replace("miscellaneous", "misc").replace("criminal", "crl").replace("crl.", "crl").replace("(a)", "").replace("(ad)", "");
        return t.replaceAll("[^a-z]", "").replace("criminal", "crl");
    }

    private ChamberParser() { }
}
