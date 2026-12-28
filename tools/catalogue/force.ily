#(define dump-port #f)
#(define (dump . xs) (if (not dump-port) (set! dump-port (open-output-file (getenv "DUMPFILE")))) (for-each (lambda (x) (display x dump-port) (display " " dump-port)) xs) (newline dump-port) (force-output dump-port))
#(define all-staves '())
% 0: between the staves, for both hands.
#(define (staff-no ctx) (let ((st (ly:context-find ctx 'Staff)))
  (if (not st) 0 (let ((k (assq st all-staves))) (if k (cdr k) (let ((n (+ 1 (length all-staves))) (i (ly:context-id st))) (set! all-staves (acons st n all-staves)) (dump "S" n (if (string-null? i) "-" (string-delete #\space i))) n))))))
#(define (hidden? grob) (or (eq? #t (ly:grob-property grob 'transparent)) (not (ly:grob-property-data grob 'stencil))))
#(define (when-of b) (let ((m (if (ly:grob? b) (grob::when b) #f))) (if (ly:moment? m) (ly:moment-main m) "?")))
% How loud it is printed, as text: loudness (D), louder and softer (H), accents (A), the pedal (P), and note heads (N) to know the staves by.
#(define (force-dumper ctx)
  (let ((spans '()))
  (make-engraver
   (listeners
    ((sustain-event engraver event) (dump "P" (ly:moment-main (ly:context-current-moment ctx)) (if (eqv? (ly:event-property event 'span-direction) START) "down" "up"))))
   (acknowledgers
    ((note-head-interface engraver grob source)
      (let* ((ev (ly:grob-property grob 'cause)) (p (if (ly:stream-event? ev) (ly:event-property ev 'pitch) #f)))
       (if (ly:pitch? p) (dump "N" (staff-no (ly:translator-context source)) (ly:pitch-semitones p) (ly:moment-main (ly:context-current-moment ctx))))))
    ((script-interface engraver grob source)
      (let* ((ev (ly:grob-property grob 'cause)) (kind (if (ly:stream-event? ev) (ly:event-property ev 'articulation-type) #f)))
       (if (and kind (not (null? kind)) (not (hidden? grob))) (dump "A" (staff-no (ly:translator-context source)) (ly:moment-main (ly:context-current-moment ctx)) kind))))
    ((dynamic-interface engraver grob source)
      (let ((ev (ly:grob-property grob 'cause)) (staff (staff-no (ly:translator-context source))) (now (ly:moment-main (ly:context-current-moment ctx))))
       (if (and (ly:stream-event? ev) (not (hidden? grob)))
        (cond ((ly:item? grob) (let ((text (ly:event-property ev 'text))) (if (string? text) (dump "D" staff now text))))
              ((ly:spanner? grob) (set! spans (cons (list grob staff now (if (ly:in-event-class? ev 'crescendo-event) "louder" "softer")) spans))))))))
   ((finalize engraver)
     (for-each (lambda (s) (dump "H" (cadr s) (caddr s) (when-of (ly:spanner-bound (car s) RIGHT)) (cadddr s))) (reverse spans))))))
#(define (score-start ctx) (make-engraver ((initialize engraver) (dump "SCORE"))))
\layout { \context { \Score \consists #score-start \consists #force-dumper } }
