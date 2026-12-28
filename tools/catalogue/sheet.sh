# conv.sh <file.ly> <name>: runs LilyPond on a copy and leaves dump/<name>.txt. DUMPS is the folder that holds dump.ily, dump/ and log/.
here=${DUMPS:-/home/user/mutopia}
d=$(dirname "$1"); w=/tmp/lys-$2; rm -rf "$w"; cp -r "$d" "$w"; cd "$w" || exit 1; f=$(basename "$1")
for x in *.ly *.ily; do [ -f "$x" ] || continue
  iconv -f utf-8 -t utf-8 "$x" >/dev/null 2>&1 || { iconv -f latin1 -t utf-8 "$x" > x.tmp && mv x.tmp "$x"; }
  grep -q '\\version *"2\.2[0-9]' "$x" || convert-ly -e "$x" >/dev/null 2>&1
  sed -i -E "s/'MarkEvent/'AdHocMarkEvent/; s/\\\\applyMusic #unfold-repeats/\\\\unfoldRepeats/; s/#1\\\\tuplet/#1 \\\\tuplet/; s/-?\\\\deprecated(dim|cresc)/\\\\\1/; /override-auto-beam-setting/d; /^ *\\\\override Fingering.staff-padding = #'\(\)/d" "$x"
done
export DUMPFILE=$here/sheet/$2.txt; rm -f "$DUMPFILE"
timeout ${LIMIT:-100} lilypond -dbackend=null -dno-point-and-click -dinclude-settings="$here/sheet.ily" -o out "$f" > "$here/slog/$2.log" 2>&1 &
# Only the notes are wanted: stop before the pages are laid out.
p=$!; while kill -0 $p 2>/dev/null; do grep -q "Finding the ideal\|Fitting music\|output-stencils" "$here/slog/$2.log" && { kill $p; break; }; sleep 0.2; done
wait $p 2>/dev/null; cd /; rm -rf "$w"
