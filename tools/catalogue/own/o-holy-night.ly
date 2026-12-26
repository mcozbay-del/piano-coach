\version "2.24.0"
\include "italiano.ly"
% O Holy Night, simple version: the voice line and the bass of the score for voice and piano,
% Mutopia-2005/12/09-640, typed by Gerard Greco, CC0. The last bars are the piano's own ending, without its trill.
pd = {} pb = {}
melodie = \relative do' {
  \clef treble
  \key do\major
  \time 4/4
  \stemUp
  R1
  | r4 r8. mi16 mi4 ~ mi8. sol16
  | sol4 ~ sol8. sol16 la8. la16 fa8. la16
  | \stemDown do2 \stemUp sol8 r16 sol16 mi8. re16
  | do4 mi8. fa16 sol4 fa8. re16
  | do2 r2
  | r2 mi4 mi8. mi16
  | sol4 ~ sol8. sol16 la8. la16 fa8. la16
  | \stemDown do2 \stemUp sol8 r16 sol16 fad8. mi16
  | si'4 sol8. la16 \stemDown si4 \acciaccatura re8 do8. si16
  | \stemUp mi,2 r4 r8.   sol16
  | sol4 la4 re,4 sol4
  | la8. sol16 \stemDown do8. \stemUp mi,16 la4 sol8 r16 sol16
  | sol4 la4 re,4 sol4
  | la8. sol16 \stemDown do8. \stemUp mi,16 sol4 ~ sol8 r8
  | \stemDown do2 ~ do4 \stemUp si8. la16
  | \stemDown si2 ~ si4 ~ si8. si16
  | re2 ~ re8. \stemUp la16 la8. la16
  | \stemDown do2 do4 r8. do16
  | mi2 ( re4..) \stemUp sol,16
  | \stemDown do2 ~ do4 (si8.) la16
  | \stemUp sol2 ~ sol8. sol16 \acciaccatura si8 la8. sol16
  | sol2. r8. \stemDown do16
  | re2 ~ re4.. \stemUp sol,16
  | \stemDown mi'2 ~ mi4 re4
  | do2 si4 do8. re16
  | do2 \relative do' { <do sol' do>4 ~ <do sol' do>8. <do sol' si>16
  <do fa si>2 <re fa la>4 <re fa la>8. <re fa la>16
  <fa re' fa>2 <mi sol do mi>4 <fa la re>4
  <mi sol do>2 << {fa2} \\ { \appoggiatura {la16 si16 do16} do2 } >>
  <mi, do'>2 <mi do'>2
  <mi do'>1 }
}
basse = \relative do, {
  \clef bass
  %1
  <do sol' do>1
  %2
  <do sol' do>1
  %3
  \stemDown <do sol' do>2
  <fa do'>2
  %4
  <do sol' do>2
  <do do'>2
  %5
  <sol sol'>1
  %6
  <do sol' do>1
  %7
  <do sol' do>1
  %8
  <do mi sol do>2
  <fa do'>2
  %9
  <do sol' do>2
  <do mi do'>2
  %10
  <si si'>2
  <si si'>2
  %11
  mi2 r2
  %12
  << {\stemDown \slurDown si'4 (sol4 si4 sol4)} \\ si,1 >>
  %13
  << {\stemDown \slurDown do'4 (sol4 do4 sol4)} \\ do,1 >>
  %14
  << {\stemDown \slurDown si'4 (sol4 si4 sol4)} \\ si,1 >>
  %15
  << {\stemDown \slurDown do'4 (sol4 do4) r4} \\ {do,2 ~ do4 s4} >>
  %16
  \appoggiatura{   la16  [ mi'16]} <la, la'>1
  %17
  \appoggiatura{mi16 [ si'16]} <mi, mi'>1
  %18
  \appoggiatura{re16 [ la'16]} <re, re'>1
  %19
  \appoggiatura{la'16 [ mi'16]} <la, la'>1
  %20
  \stemDown <sol sol'>2 <fa fa'>2
  %21
  <mi mi'>2 <fa fa'>2
  %22
  <sol sol'>2 <sol sol'>2
  %23
  \dynamicDown <do, do'>4 <mi mi'>4 <sol sol'>4 <do do'>4
  %24
  <sol sol'>2 <fa fa'>2
  %25
  <mi mi'>2 <fa fa'>2
  %26
  <sol sol'>2 <sol sol'>4   r4
  %27
  \times 2/3 {\stemDown do8 ([ mi8 sol8 do8 mi8 do]) } << { \pb \stemDown   mi,2 } \\ \times 2/3 {\stemDown   \slurUp mi8 ([ sol8 do8 mi8 do8 sol8 ]) } >>
  %28
  << { \pb \stemDown   fa2 } \\ \times 2/3 {\stemUp  \slurDown fa8 ([ la8 do8 fa8 do8 la8 ]) } >>
  << { \pb \stemDown   re,2 } \\ \times 2/3 {\stemUp  \slurDown re8 ([ fa8 la8 re8 la8 fa8 ]) } >>
  %29
  << { \pb \stemDown   si,2 } \\ \times 2/3 {\stemUp  \slurDown si8 ([ re8 sol8 si8 sol8 re8 ]) } >>
  << { \pb \stemDown   do4 } \\ \times 2/3 {\stemUp do8 [ sol'8 do8 ] } >>
  << { \pb \stemDown   fa,,4 } \\ \times 2/3 {\stemUp  fa8 [ re'8 fa8 ] } >>
  %30
  << { \pb \stemDown   sol,2 } \\ \times 2/3 {\stemUp  \slurDown sol8 ([ do8 mi8 sol8 mi8 do8 ]) } >>
  << { \pb \stemDown   sol2 } \\ \times 2/3 {\stemUp  \slurDown sol8 ([ re'8 fa8 sol8 fa8 re8 ]) } >>
  %31
  \times 2/3 {\stemDown \slurUp do8 ([ mi8 sol8 do8 mi8 sol8]) }
  \times 2/3 {\stemDown \slurUp do8 ([ sol8 mi8 do8 sol8 mi8]) }
  %32
  do1
}
\score { \new PianoStaff << \new Staff = "up" \melodie \new Staff = "down" \basse >> \layout { } }
