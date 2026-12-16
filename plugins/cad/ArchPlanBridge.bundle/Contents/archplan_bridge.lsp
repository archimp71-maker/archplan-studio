;;; ============================================================================
;;; ArchPlan Bridge for AutoCAD / ZWCAD / BricsCAD (v1.0.0)
;;; Offline loopback link to ArchPlan Studio (BRIDGE_PROTOCOL.md §5, §6).
;;; Commands:
;;;   APCONNECT  - 연결 확인 (127.0.0.1:47800..47809)
;;;   APBUILD    - 전체 씬 빌드 (대지·매스·조닝·스페이스프로그램·평면·스케치)
;;;   APSITE / APMASS / APZONE / APPROG / APPLAN / APSTUDY - 그룹별 빌드
;;;   APLIVE     - 라이브 링크 ON/OFF (명령 종료 시 자동 동기화)
;;;   APSYNC     - 대기 중인 ArchPlan 명령 즉시 동기화
;;;   APSEND     - 선택한 폴리선/선/3DFACE를 ArchPlan 디자인 스터디로 전송
;;;   APCLEAR    - ArchPlan이 만든 AP_* 레이어 요소 지우기
;;;   APHELP     - 도움말 출력
;;; ============================================================================

(vl-load-com)

(setq *AP_PORT* nil)
(setq *AP_LAST_SEQ* 0)
(setq *AP_LIVE_ON* nil)
(setq *AP_REACTOR* nil)
(setq *AP_BUSY* nil)
(setq *AP_VERSION* "1.0.0")

;; ------------------------------------------------------------------ paths & IO
(defun ap--bridge-dir (/ ad)
  (setq ad (getenv "APPDATA"))
  (if (and ad (> (strlen ad) 0))
    (strcat ad "\\ArchPlan\\bridge")
    "C:\\Temp\\ArchPlan\\bridge"
  )
)

(defun ap--read-utf8-file (filepath / st txt f line lines)
  (setq txt nil)
  ;; Try ADODB.Stream first so Korean UTF-8 survives on all Windows locales
  (vl-catch-all-apply
    (function
      (lambda ()
        (setq st (vlax-create-object "ADODB.Stream"))
        (if st
          (progn
            (vlax-put-property st 'Type 2)
            (vlax-put-property st 'Charset "utf-8")
            (vlax-invoke-method st 'Open)
            (vlax-invoke-method st 'LoadFromFile filepath)
            (setq txt (vlax-invoke-method st 'ReadText -1))
            (vlax-invoke-method st 'Close)
            (vlax-release-object st)
          )
        )
      )
    )
  )
  ;; Fallback to standard open/read-line
  (if (and (null txt) (findfile filepath))
    (progn
      (setq f (open filepath "r") lines "")
      (if f
        (progn
          (while (setq line (read-line f))
            (setq lines (strcat lines line "\n"))
          )
          (close f)
          (setq txt lines)
        )
      )
    )
  )
  ;; Strip UTF-8 BOM if present
  (if (and txt (> (strlen txt) 0) (= (ascii (substr txt 1 1)) 239))
    (setq txt (substr txt 4))
  )
  txt
)

(defun ap--make-http (/ obj)
  (setq obj nil)
  (foreach progid '("MSXML2.ServerXMLHTTP.6.0" "MSXML2.XMLHTTP.6.0" "MSXML2.XMLHTTP" "WinHttp.WinHttpRequest.5.1")
    (if (null obj)
      (vl-catch-all-apply
        (function (lambda () (setq obj (vlax-create-object progid))))
      )
    )
  )
  obj
)

(defun ap--http (method url body timeoutMs / http status resp err)
  (setq resp nil)
  (setq http (ap--make-http))
  (if http
    (progn
      (setq err
        (vl-catch-all-apply
          (function
            (lambda ()
              ;; setTimeouts exists on ServerXMLHTTP and WinHttpRequest
              (vl-catch-all-apply
                (function (lambda () (vlax-invoke-method http 'setTimeouts timeoutMs timeoutMs timeoutMs timeoutMs)))
              )
              (vlax-invoke-method http 'Open method url :vlax-false)
              (if body
                (progn
                  (vlax-invoke-method http 'setRequestHeader "Content-Type" "application/json; charset=utf-8")
                  (vlax-invoke-method http 'Send body)
                )
                (vlax-invoke-method http 'Send)
              )
              (setq status (vlax-get-property http 'Status))
              (if (and (>= status 200) (< status 300))
                (setq resp (vlax-get-property http 'ResponseText))
              )
            )
          )
        )
      )
      (vl-catch-all-apply (function (lambda () (vlax-release-object http))))
      (if (vl-catch-all-error-p err) (setq resp nil))
    )
  )
  resp
)

(defun ap--read-port-file (/ pf txt n)
  (setq pf (strcat (ap--bridge-dir) "\\port.txt"))
  (if (findfile pf)
    (progn
      (setq txt (ap--read-utf8-file pf))
      (if txt
        (progn
          (setq n (atoi (vl-string-trim " \t\r\n" txt)))
          (if (and (> n 0) (< n 65536)) n nil)
        )
      )
    )
  )
)

(defun ap--health-at (port / r)
  (setq r (ap--http "GET" (strcat "http://127.0.0.1:" (itoa port) "/health") nil 450))
  (if (and r (vl-string-search "\"ok\":true" r)) r nil)
)

(defun ap--discover (/ cand p found fp)
  (setq cand '())
  (if *AP_PORT* (setq cand (append cand (list *AP_PORT*))))
  (setq fp (ap--read-port-file))
  (if (and fp (not (member fp cand))) (setq cand (append cand (list fp))))
  (setq p 47800)
  (while (<= p 47809)
    (if (not (member p cand)) (setq cand (append cand (list p))))
    (setq p (1+ p))
  )
  (setq found nil)
  (foreach cp cand
    (if (null found)
      (if (ap--health-at cp) (setq found cp))
    )
  )
  (setq *AP_PORT* found)
  found
)

(defun ap--json-escape (s / out i ch)
  (setq out "" i 1)
  (while (<= i (strlen s))
    (setq ch (substr s i 1))
    (cond
      ((= ch "\\") (setq out (strcat out "\\\\")))
      ((= ch "\"") (setq out (strcat out "\\\"")))
      ((= ch "\n") (setq out (strcat out " ")))
      ((= ch "\r") (setq out (strcat out " ")))
      (T (setq out (strcat out ch)))
    )
    (setq i (1+ i))
  )
  out
)

(defun ap--post-event (jsonBody / port)
  (setq port (if *AP_PORT* *AP_PORT* (ap--discover)))
  (if port
    (ap--http "POST" (strcat "http://127.0.0.1:" (itoa port) "/event") jsonBody 1500)
  )
)

(defun ap--send-hello (/ prod)
  (setq prod (strcat "CAD " (if (getvar "ACADVER") (getvar "ACADVER") "")))
  (ap--post-event
    (strcat "{\"host\":\"cad\",\"type\":\"hello\",\"product\":\"" (ap--json-escape prod)
            "\",\"pluginVersion\":\"" *AP_VERSION* "\"}")
  )
)

(defun ap--send-ack (seq ok msg)
  (ap--post-event
    (strcat "{\"host\":\"cad\",\"type\":\"ack\",\"seq\":" (itoa seq)
            ",\"ok\":" (if ok "true" "false")
            ",\"message\":\"" (ap--json-escape msg) "\"}")
  )
)

;; ------------------------------------------------------------------ units & layers
(defun ap--unit-scale (/ u)
  ;; INSUNITS: 4=mm, 5=cm, 6=m. Default mm (Korean CAD practice).
  (setq u (getvar "INSUNITS"))
  (cond
    ((= u 6) 1.0)
    ((= u 5) 100.0)
    ((= u 4) 1000.0)
    (T 1000.0)
  )
)

(defun ap--ensure-text-style (/ doc styles st)
  (if (null (tblsearch "STYLE" "AP_KOR"))
    (vl-catch-all-apply
      (function
        (lambda ()
          (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
          (setq styles (vla-get-TextStyles doc))
          (setq st (vla-Add styles "AP_KOR"))
          (vl-catch-all-apply (function (lambda () (vla-SetFont st "Malgun Gothic" :vlax-false :vlax-false 129 0))))
        )
      )
    )
  )
)

(defun ap--ensure-layer (lname aci / doc layers lay)
  (if (null (tblsearch "LAYER" lname))
    (progn
      (if (null
            (entmake
              (list
                '(0 . "LAYER")
                '(100 . "AcDbSymbolTableRecord")
                '(100 . "AcDbLayerTableRecord")
                (cons 2 lname)
                '(70 . 0)
                (cons 62 (if (and aci (> aci 0) (< aci 256)) aci 7))
                '(6 . "Continuous")
              )
            )
          )
        (vl-catch-all-apply
          (function
            (lambda ()
              (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
              (setq layers (vla-get-Layers doc))
              (setq lay (vla-Add layers lname))
              (vla-put-Color lay aci)
            )
          )
        )
      )
    )
  )
)

(defun ap--group-prefix (gid)
  (cond
    ((= gid "site") "AP_SITE_*")
    ((= gid "mass") "AP_MASS_*")
    ((= gid "zoning") "AP_ZONE_*")
    ((= gid "program") "AP_PROG_*")
    ((= gid "plan") "AP_PLAN_*")
    ((= gid "study") "AP_STUDY_*")
    (T "AP_*")
  )
)

(defun ap--clear-wildcard (wc / ss i n)
  (setq n 0)
  (setq ss (ssget "X" (list (cons 8 wc))))
  (if ss
    (progn
      (setq i 0)
      (while (< i (sslength ss))
        (entdel (ssname ss i))
        (setq n (1+ n) i (1+ i))
      )
    )
  )
  n
)

;; ------------------------------------------------------------------ geometry builders
(defun ap--all-same-z (pts / z0 ok)
  (setq z0 (caddr (car pts)) ok T)
  (foreach p pts
    (if (> (abs (- (caddr p) z0)) 1e-4) (setq ok nil))
  )
  ok
)

(defun ap--make-lwpoly (lname pts2d z closed / elist)
  (setq elist
    (list
      '(0 . "LWPOLYLINE")
      '(100 . "AcDbEntity")
      (cons 8 lname)
      '(100 . "AcDbPolyline")
      (cons 90 (length pts2d))
      (cons 70 (if closed 1 0))
      (cons 38 z)
    )
  )
  (foreach p pts2d
    (setq elist (append elist (list (cons 10 (list (car p) (cadr p))))))
  )
  (entmakex elist)
)

(defun ap--make-pline (ms lname pts closed sc / spts z0 flat arr obj)
  (setq spts (mapcar (function (lambda (p) (list (* (car p) sc) (* (cadr p) sc) (* (caddr p) sc)))) pts))
  (if (ap--all-same-z spts)
    (progn
      (setq z0 (caddr (car spts)))
      (if (ap--make-lwpoly lname (mapcar (function (lambda (p) (list (car p) (cadr p)))) spts) z0 closed) T nil)
    )
    (progn
      (if closed (setq spts (append spts (list (car spts)))))
      (setq flat '())
      (foreach p spts (setq flat (append flat p)))
      (setq arr (vlax-make-safearray vlax-vbDouble (cons 0 (1- (length flat)))))
      (vlax-safearray-fill arr flat)
      (setq obj nil)
      (vl-catch-all-apply
        (function
          (lambda ()
            (setq obj (vla-Add3DPoly ms arr))
            (vla-put-Layer obj lname)
          )
        )
      )
      (if obj T nil)
    )
  )
)

(defun ap--make-3dface (lname p1 p2 p3 p4)
  (entmakex
    (list
      '(0 . "3DFACE")
      '(100 . "AcDbEntity")
      (cons 8 lname)
      '(100 . "AcDbFace")
      (cons 10 p1)
      (cons 11 p2)
      (cons 12 p3)
      (cons 13 p4)
    )
  )
)

(defun ap--make-prism-faces (lname spts z0 z1 / n i nxt a b c d p0)
  ;; Fallback prism built from 3DFACE quads + fan caps (works in every CAD incl. LT/ZWCAD)
  (setq n (length spts) i 0)
  (while (< i n)
    (setq nxt (rem (1+ i) n))
    (setq a (list (car (nth i spts)) (cadr (nth i spts)) z0))
    (setq b (list (car (nth nxt spts)) (cadr (nth nxt spts)) z0))
    (setq c (list (car (nth nxt spts)) (cadr (nth nxt spts)) z1))
    (setq d (list (car (nth i spts)) (cadr (nth i spts)) z1))
    (ap--make-3dface lname a b c d)
    (setq i (1+ i))
  )
  ;; top & bottom caps (triangle fan from vertex 0)
  (setq p0 (car spts) i 1)
  (while (< (1+ i) n)
    (ap--make-3dface lname
      (list (car p0) (cadr p0) z0)
      (list (car (nth (1+ i) spts)) (cadr (nth (1+ i) spts)) z0)
      (list (car (nth i spts)) (cadr (nth i spts)) z0)
      (list (car (nth i spts)) (cadr (nth i spts)) z0)
    )
    (ap--make-3dface lname
      (list (car p0) (cadr p0) z1)
      (list (car (nth i spts)) (cadr (nth i spts)) z1)
      (list (car (nth (1+ i) spts)) (cadr (nth (1+ i) spts)) z1)
      (list (car (nth (1+ i) spts)) (cadr (nth (1+ i) spts)) z1)
    )
    (setq i (1+ i))
  )
  T
)

(defun ap--make-prism (ms lname pts2d z0m z1m sc / spts z0 z1 h ent vobj objs regList reg solid ok)
  (if (< (length pts2d) 3)
    nil
    (progn
      (setq spts (mapcar (function (lambda (p) (list (* (car p) sc) (* (cadr p) sc)))) pts2d))
      (setq z0 (* z0m sc) z1 (* z1m sc) h (- z1 z0))
      (if (< (abs h) 1e-3)
        nil
        (progn
          (setq ok nil)
          (setq ent (ap--make-lwpoly lname spts z0 T))
          (if ent
            (progn
              (vl-catch-all-apply
                (function
                  (lambda ()
                    (setq vobj (vlax-ename->vla-object ent))
                    (setq objs (vlax-make-safearray vlax-vbObject '(0 . 0)))
                    (vlax-safearray-put-element objs 0 vobj)
                    (setq regList (vlax-safearray->list (vlax-variant-value (vla-AddRegion ms objs))))
                    (if (and regList (> (length regList) 0))
                      (progn
                        (setq reg (car regList))
                        (setq solid (vla-AddExtrudedSolid ms reg h 0.0))
                        (vla-put-Layer solid lname)
                        (vla-Delete reg)
                        (vla-Delete vobj)
                        (setq ok T)
                      )
                    )
                  )
                )
              )
              ;; If solid failed, delete helper polyline and fall back to 3DFACE prism
              (if (null ok)
                (progn
                  (if (entget ent) (entdel ent))
                  (setq ok (ap--make-prism-faces lname spts z0 z1))
                )
              )
            )
          )
          ok
        )
      )
    )
  )
)

(defun ap--make-text (lname at h txt sc / pt)
  (setq pt (list (* (car at) sc) (* (cadr at) sc) (* (caddr at) sc)))
  (if (entmakex
        (list
          '(0 . "TEXT")
          '(100 . "AcDbEntity")
          (cons 8 lname)
          '(100 . "AcDbText")
          (cons 10 pt)
          (cons 40 (* h sc))
          (cons 1 txt)
          (cons 7 (if (tblsearch "STYLE" "AP_KOR") "AP_KOR" "Standard"))
        )
      )
    T
    nil
  )
)

;; ------------------------------------------------------------------ scene runner
(defun ap--build-from-sexp (sexp clearFlag / doc ms sc groups grp gid glabel layers lay lname aci items it kind ok nPrisms nPlines nTexts nSkip nDel)
  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq ms (vla-get-ModelSpace doc))
  (setq sc (ap--unit-scale))
  (setq nPrisms 0 nPlines 0 nTexts 0 nSkip 0 nDel 0)
  (ap--ensure-text-style)
  (vla-StartUndoMark doc)
  (setq groups (cdr (assoc "groups" sexp)))
  (foreach grp groups
    (setq gid (car grp) glabel (cadr grp) layers (cddr grp))
    (if clearFlag (setq nDel (+ nDel (ap--clear-wildcard (ap--group-prefix gid)))))
    (foreach lay layers
      (setq lname (car lay) aci (cadr lay) items (cddddr (cdr lay)))
      ;; layer tuple = (name aci r g b item1 item2 ...) -> 5 header elems
      (ap--ensure-layer lname aci)
      (foreach it items
        (setq kind (car it))
        (cond
          ((= kind "prism")
            (if (ap--make-prism ms lname (cadr it) (caddr it) (cadddr it) sc)
              (setq nPrisms (1+ nPrisms))
              (setq nSkip (1+ nSkip))
            )
          )
          ((= kind "pline")
            (if (ap--make-pline ms lname (caddr it) (= (cadr it) 1) sc)
              (setq nPlines (1+ nPlines))
              (setq nSkip (1+ nSkip))
            )
          )
          ((= kind "text")
            (if (ap--make-text lname (cadr it) (caddr it) (cadddr it) sc)
              (setq nTexts (1+ nTexts))
              (setq nSkip (1+ nSkip))
            )
          )
          (T (setq nSkip (1+ nSkip)))
        )
      )
    )
  )
  (vla-EndUndoMark doc)
  (list nPrisms nPlines nTexts nSkip nDel)
)

(defun ap--fetch-and-build (groupCsv clearFlag / port url raw offline fpath sexp res msg oldCmd)
  (setq oldCmd (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq raw nil offline nil)
  (setq port (if *AP_PORT* *AP_PORT* (ap--discover)))
  (if port
    (progn
      (setq url (strcat "http://127.0.0.1:" (itoa port) "/scene.lsp"
                        (if (and groupCsv (> (strlen groupCsv) 0)) (strcat "?groups=" groupCsv) "")))
      (setq raw (ap--http "GET" url nil 4000))
    )
  )
  (if (or (null raw) (= raw "nil") (< (strlen raw) 5))
    (progn
      (setq fpath (strcat (ap--bridge-dir) "\\scene.lsp"))
      (if (findfile fpath)
        (progn
          (setq raw (ap--read-utf8-file fpath))
          (setq offline T)
        )
      )
    )
  )
  (if (or (null raw) (< (strlen raw) 5))
    (princ (strcat "\n[ArchPlan] 연결 실패 및 오프라인 scene.lsp 없음 (" (ap--bridge-dir) "\\scene.lsp)\n"))
    (progn
      (setq sexp (vl-catch-all-apply 'read (list raw)))
      (if (or (vl-catch-all-error-p sexp) (not (listp sexp)))
        (princ "\n[ArchPlan] scene.lsp 파싱 오류\n")
        (progn
          (setq res (ap--build-from-sexp sexp clearFlag))
          (if (not offline) (ap--send-hello))
          (setq msg (strcat "매스 " (itoa (nth 0 res)) ", 선 " (itoa (nth 1 res))
                            ", 문자 " (itoa (nth 2 res))
                            (if (> (nth 3 res) 0) (strcat " (건너뜀 " (itoa (nth 3 res)) ")") "")))
          (princ (strcat "\n[ArchPlan] 빌드 완료" (if offline " (오프라인)" "") " — " msg "\n"))
          msg
        )
      )
    )
  )
  (setvar "CMDECHO" oldCmd)
  msg
)

;; ------------------------------------------------------------------ poll / live link
;; Tiny targeted parser for /poll response: {"revision":N,"commands":[{"seq":1,"action":"build","groups":["site"],...}]}
(defun ap--extract-int (str key / pos sub i ch digits)
  (setq pos (vl-string-search key str))
  (if (null pos)
    nil
    (progn
      (setq sub (substr str (+ pos (strlen key) 1)) i 1 digits "")
      (while (and (<= i (strlen sub)) (not (wcmatch (substr sub i 1) "[0-9-]"))) (setq i (1+ i)))
      (while (and (<= i (strlen sub)) (wcmatch (substr sub i 1) "[0-9-]"))
        (setq digits (strcat digits (substr sub i 1)) i (1+ i))
      )
      (if (> (strlen digits) 0) (atoi digits) nil)
    )
  )
)

(defun ap--extract-str (str key / pos sub q1 q2)
  (setq pos (vl-string-search key str))
  (if (null pos)
    nil
    (progn
      (setq sub (substr str (+ pos (strlen key) 1)))
      (setq q1 (vl-string-search "\"" sub))
      (if q1
        (progn
          (setq sub (substr sub (+ q1 2)))
          (setq q2 (vl-string-search "\"" sub))
          (if q2 (substr sub 1 q2) nil)
        )
      )
    )
  )
)

(defun ap--extract-groups (str / pos sub b1 b2 inner g out)
  (setq pos (vl-string-search "\"groups\"" str) out "")
  (if pos
    (progn
      (setq sub (substr str (+ pos 9)))
      (setq b1 (vl-string-search "[" sub) b2 (vl-string-search "]" sub))
      (if (and b1 b2 (> b2 b1))
        (progn
          (setq inner (substr sub (+ b1 2) (- b2 b1 1)))
          (foreach g '("site" "mass" "zoning" "program" "plan" "study")
            (if (vl-string-search (strcat "\"" g "\"") inner)
              (setq out (if (= out "") g (strcat out "," g)))
            )
          )
        )
      )
    )
  )
  out
)

(defun ap--poll-once (/ port url resp pos chunk seq action grps msg n)
  (if *AP_BUSY* (exit))
  (setq *AP_BUSY* T)
  (vl-catch-all-apply
    (function
      (lambda ()
        (setq port (if *AP_PORT* *AP_PORT* (ap--discover)))
        (if port
          (progn
            (setq url (strcat "http://127.0.0.1:" (itoa port) "/poll?host=cad&after=" (itoa *AP_LAST_SEQ*)))
            (setq resp (ap--http "GET" url nil 600))
            (if (and resp (vl-string-search "\"seq\"" resp))
              (progn
                ;; Process commands in order (split on {"seq":)
                (setq pos (vl-string-search "\"seq\"" resp))
                (while pos
                  (setq resp (substr resp (+ pos 1)))
                  (setq pos (vl-string-search "\"seq\"" (substr resp 6)))
                  (setq chunk (if pos (substr resp 1 (+ pos 5)) resp))
                  (setq seq (ap--extract-int chunk "\"seq\""))
                  (setq action (ap--extract-str chunk "\"action\""))
                  (setq grps (ap--extract-groups chunk))
                  (if (and seq (> seq *AP_LAST_SEQ*))
                    (progn
                      (setq *AP_LAST_SEQ* seq)
                      (cond
                        ((= action "ping") (ap--send-ack seq T "pong (CAD)"))
                        ((= action "clear")
                          (setq n (ap--clear-wildcard "AP_*"))
                          (ap--send-ack seq T (strcat "cleared " (itoa n) " entities"))
                        )
                        (T
                          (setq msg (ap--fetch-and-build grps T))
                          (ap--send-ack seq (if msg T nil) (if msg msg "build failed"))
                        )
                      )
                    )
                  )
                  (if pos (setq resp (substr resp (+ pos 6))))
                )
              )
            )
          )
        )
      )
    )
  )
  (setq *AP_BUSY* nil)
)

(defun ap--reactor-cb (reactor params / cmd)
  (setq cmd (if (and params (car params)) (strcase (car params)) ""))
  ;; Avoid re-entrancy on our own commands
  (if (and *AP_LIVE_ON* (not *AP_BUSY*) (not (wcmatch cmd "AP*")))
    (ap--poll-once)
  )
)

;; ------------------------------------------------------------------ selection export (APSEND)
(defun ap--pt-json (p invSc)
  (strcat "[" (rtos (* (car p) invSc) 2 4) ","
              (rtos (* (cadr p) invSc) 2 4) ","
              (rtos (* (if (caddr p) (caddr p) 0.0) invSc) 2 4) "]")
)

(defun ap--poly-json (pts closed invSc / s first)
  (setq s "{\"closed\":" (if closed "true" "false") ",\"pts\":[" first T)
  (foreach p pts
    (if (not first) (setq s (strcat s ",")))
    (setq s (strcat s (ap--pt-json p invSc)) first nil)
  )
  (strcat s "]}")
)

(defun ap--entity-polylines (en invSc / ed et z closed pts p1 p2 p3 p4 vtx)
  (setq ed (entget en) et (cdr (assoc 0 ed)))
  (cond
    ((= et "LWPOLYLINE")
      (setq z (if (assoc 38 ed) (cdr (assoc 38 ed)) 0.0))
      (setq closed (= 1 (logand 1 (if (assoc 70 ed) (cdr (assoc 70 ed)) 0))))
      (setq pts '())
      (foreach item ed
        (if (= (car item) 10)
          (setq pts (append pts (list (list (cadr item) (caddr item) z))))
        )
      )
      (if (>= (length pts) 2) (list (ap--poly-json pts closed invSc)) nil)
    )
    ((= et "LINE")
      (list (ap--poly-json (list (cdr (assoc 10 ed)) (cdr (assoc 11 ed))) nil invSc))
    )
    ((= et "3DFACE")
      (setq p1 (cdr (assoc 10 ed)) p2 (cdr (assoc 11 ed)) p3 (cdr (assoc 12 ed)) p4 (cdr (assoc 13 ed)))
      (setq pts (if (< (distance p3 p4) 1e-4) (list p1 p2 p3) (list p1 p2 p3 p4)))
      (list (ap--poly-json pts T invSc))
    )
    ((= et "POLYLINE")
      (setq closed (= 1 (logand 1 (if (assoc 70 ed) (cdr (assoc 70 ed)) 0))))
      (setq pts '() vtx (entnext en))
      (while (and vtx (= (cdr (assoc 0 (entget vtx))) "VERTEX"))
        (setq pts (append pts (list (cdr (assoc 10 (entget vtx))))))
        (setq vtx (entnext vtx))
      )
      (if (>= (length pts) 2) (list (ap--poly-json pts closed invSc)) nil)
    )
    (T nil)
  )
)

;; ------------------------------------------------------------------ commands
(defun c:APCONNECT (/ port)
  (setq port (ap--discover))
  (if port
    (progn
      (ap--send-hello)
      (princ (strcat "\n[ArchPlan] 연결됨: http://127.0.0.1:" (itoa port)
                     " | 도면 단위 배율: 1m = " (rtos (ap--unit-scale) 2 1) " 도면단위\n"))
    )
    (princ (strcat "\n[ArchPlan] 실행 중인 ArchPlan Studio를 찾지 못했습니다 (47800~47809).\n"
                   "오프라인 파일 경로: " (ap--bridge-dir) "\\scene.lsp\n"))
  )
  (princ)
)

(defun c:APBUILD () (ap--fetch-and-build nil T) (princ))
(defun c:APSITE  () (ap--fetch-and-build "site" T) (princ))
(defun c:APMASS  () (ap--fetch-and-build "mass" T) (princ))
(defun c:APZONE  () (ap--fetch-and-build "zoning" T) (princ))
(defun c:APPROG  () (ap--fetch-and-build "program" T) (princ))
(defun c:APPLAN  () (ap--fetch-and-build "plan" T) (princ))
(defun c:APSTUDY () (ap--fetch-and-build "study" T) (princ))

(defun c:APSYNC ()
  (ap--poll-once)
  (princ "\n[ArchPlan] 동기화 확인 완료.\n")
  (princ)
)

(defun c:APLIVE ()
  (if *AP_LIVE_ON*
    (progn
      (setq *AP_LIVE_ON* nil)
      (if *AP_REACTOR*
        (progn
          (vl-catch-all-apply (function (lambda () (vlr-remove *AP_REACTOR*))))
          (setq *AP_REACTOR* nil)
        )
      )
      (princ "\n[ArchPlan] 라이브 링크 OFF\n")
    )
    (progn
      (setq *AP_LIVE_ON* T)
      (ap--discover)
      (ap--send-hello)
      (vl-catch-all-apply
        (function (lambda () (setq *AP_REACTOR* (vlr-command-reactor "ArchPlanLive" '((:vlr-commandEnded . ap--reactor-cb))))))
      )
      (princ "\n[ArchPlan] 라이브 링크 ON — 명령 종료 시 자동 동기화됩니다. 즉시 반영은 APSYNC 를 입력하세요.\n")
      (ap--poll-once)
    )
  )
  (princ)
)

(defun c:APSEND (/ ss unitChoice defUnit invSc i pls items payload resp)
  (setq defUnit (if (= (getvar "INSUNITS") 6) "M" "MM"))
  (initget "MM M")
  (setq unitChoice (getkword (strcat "\n현재 도면 단위 [MM/M] <" defUnit ">: ")))
  (if (null unitChoice) (setq unitChoice defUnit))
  (setq invSc (if (= unitChoice "M") 1.0 0.001))
  (princ "\nArchPlan으로 보낼 폴리선/선/3DFACE를 선택하세요: ")
  (setq ss (ssget '((0 . "LWPOLYLINE,POLYLINE,LINE,3DFACE"))))
  (if (null ss)
    (princ "\n[ArchPlan] 선택된 객체가 없습니다.\n")
    (progn
      (setq pls '() i 0)
      (while (< i (sslength ss))
        (setq items (ap--entity-polylines (ssname ss i) invSc))
        (if items (setq pls (append pls items)))
        (setq i (1+ i))
      )
      (if (null pls)
        (princ "\n[ArchPlan] 전송할 형상이 없습니다.\n")
        (progn
          (setq payload (strcat "{\"host\":\"cad\",\"type\":\"selection\",\"data\":{\"note\":\"CAD 객체 "
                                (itoa (length pls)) "개 (" unitChoice ")\",\"polylines\":["))
          (setq i 0)
          (foreach pl pls
            (if (> i 0) (setq payload (strcat payload ",")))
            (setq payload (strcat payload pl) i (1+ i))
          )
          (setq payload (strcat payload "]}}"))
          (setq resp (ap--post-event payload))
          (if resp
            (princ (strcat "\n[ArchPlan] 폴리선 " (itoa (length pls)) "개 전송 완료.\n"))
            (princ "\n[ArchPlan] 전송 실패 — ArchPlan Studio가 실행 중인지 확인하세요.\n")
          )
        )
      )
    )
  )
  (princ)
)

(defun c:APCLEAR (/ ans n)
  (initget "Yes No")
  (setq ans (getkword "\nArchPlan(AP_*) 레이어 요소를 모두 삭제할까요? [Yes/No] <No>: "))
  (if (= ans "Yes")
    (progn
      (setq n (ap--clear-wildcard "AP_*"))
      (princ (strcat "\n[ArchPlan] 객체 " (itoa n) "개 삭제 완료.\n"))
    )
  )
  (princ)
)

(defun c:APHELP ()
  (princ "\n=== ArchPlan Bridge 명령어 (AutoCAD / ZWCAD / BricsCAD) ===")
  (princ "\n  APCONNECT : ArchPlan Studio 연결 확인 (127.0.0.1:47800~47809)")
  (princ "\n  APBUILD   : 전체 씬 빌드 (대지·매스·조닝·스페이스프로그램·평면·스케치)")
  (princ "\n  APSITE / APMASS / APZONE / APPROG / APPLAN / APSTUDY : 그룹별 빌드")
  (princ "\n  APLIVE    : 라이브 링크 ON/OFF (명령 종료 시 자동 동기화)")
  (princ "\n  APSYNC    : ArchPlan에서 보낸 명령 즉시 반영")
  (princ "\n  APSEND    : 선택한 폴리선/선/3DFACE를 ArchPlan 디자인 스터디로 전송")
  (princ "\n  APCLEAR   : ArchPlan(AP_*) 요소만 지우기")
  (princ "\n============================================================\n")
  (princ)
)

(princ "\n[ArchPlan Bridge v1.0.0 로드됨] APHELP 로 명령어를 확인하세요.\n")
(princ)
