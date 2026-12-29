/* N's CAD 利用モニタ（管理画面の「📡 N's CAD 利用モニタ」タブ・2026-10-28 事業主「他人がどの機能をよく使うかリアルタイムモニタしたい」）。
 * N's CAD が機能を使うたびに送る（匿名の印＋機能名）を、Cloudflare の中継（leather-cad-presence）が持っている。ここは /monitor を数秒ごとに読んで、ランキングと直近の操作を出すだけ。
 * 「自分は除く」：このタブを開いた端末には、作家の端末の印（localStorage nsf_ga_optout=1）を自動でつける。N's CAD はその印がある端末からは、GA4 にも中継にも送らない（以後その端末は数えない）。
 * 2026-11-24（事業主「生徒とそれ以外を区分したい」）：利用登録した端末は、中継に利用者番号（8字）と区分（s＝受講生／g＝それ以外）を添えて送る。
 *   番号をお名前に置き換える名簿は、admin_guard GAS の ncadPeople（管理パスワード必須）から読む。お名前・メールは中継には載らない（中継の /monitor は誰でも読めるため）。
 * 使い方：window.NCADLive.start()（タブを開いたとき）／stop()（ほかのタブへ移ったとき）。表示先は #ncadLiveMount。 */
(function () {
  'use strict';
  var MONITOR_URL = 'https://leather-cad-presence.bouncy-xenoposeidon.workers.dev/monitor';
  var OPTOUT_KEY = 'nsf_ga_optout', POLL_MS = 5000, GA_ID = 'G-ND1T7H067Y';
  var WINDOWS = [['m5', '直近5分'], ['h1', '直近1時間'], ['today', '今日'], ['d7', '7日間'], ['all', '全期間（記録のある間）']];
  /* 機能の名前（kind）の日本語名。無いものは、名前のまま出す */
  var JA = {
    tool_select: '選択', tool_line: '直線', tool_rect: '矩形', tool_circle: '円', tool_arc: '円弧', tool_bezier: 'ベジェ', tool_path: 'ペン', tool_text: '文字', tool_dimension: '寸法（1本ずつ）', tool_ruler: '定規', tool_dashed: '点線で描く',
    tool_stitch: '目打ち', tool_mark: '目印', tool_koma: '駒合わせ', tool_trim: 'トリム', tool_offset: 'オフセット', tool_mirror: '線対称', tool_fillet: '丸（角を丸くする）', tool_chamfer: '角（斜めに切る）', tool_divide: '分割線', tool_patchfill: '柄（パッチワーク）',
    undo: '元に戻す', redo: 'やり直し', fit: '全体表示', grid: 'グリッド', snap: 'スナップ', save: '保存', saveNative: 'N\'s CAD形式で保存', open: '開く', newDoc: '新規', copy: 'コピー', delete: '削除', mirrorX: '左右反転', mirrorY: '上下反転', rotate: '回転',
    scaleOpen: '拡大縮小', mergeLines: '1本に結合', dupMerge: '重なった線を1本に', closeGaps: '隙間を閉じる', symCheck: '対称チェック', unroll: '直線に展開', delHoles: '菱目を消す',
    exportSvg: 'SVGを押した', svgDone: 'SVG書き出し', svgEmpty: 'SVG：空の図面で止まった', regShow_svg: 'SVG：登録の窓で止まった', exportDxf: 'DXFを押した', dxfDone: 'DXF書き出し', dxfEmpty: 'DXF：空の図面で止まった', regShow_dxf: 'DXF：登録の窓で止まった', exportPdf: 'PDFを押した', pdfDone: 'PDF書き出し', pdfEmpty: 'PDF：空の図面で止まった', regShow_pdf: 'PDF：登録の窓で止まった', exportPng: 'PNGを押した', pngDone: 'PNG書き出し', pngEmpty: 'PNG：空の図面で止まった', regShow_png: 'PNG：登録の窓で止まった', print: '印刷', view3d: '3D', sidePanelBtn: 'パネル', sideClose: 'パネルを閉じる', showStitch: '縫い目を見る', stitchFace: '縫い目の面',
    holeShapeApply: '菱目・丸目をまとめて変える', tfApply: '文字のフォントと大きさ', phraseSave: '定型句を保存', phraseDelete: '定型句を削除', restoreApply: '前回の続きを開く', restoreDiscard: '前回の続きを捨てる', tourSkip: 'ツアーをスキップ',
    updateNow: '新しい版：今すぐ更新', updateLater: '新しい版：あとで', bugLog: '不具合記録', hdrHide: '上の帯を隠す', hdrShow: '上の帯を出す', viewBtn: '表示メニュー', otherBtn: 'その他メニュー', releaseBtn: '更新履歴',
    startLib: '見本の型紙から始める', pcHintClose: 'PC向けの案内を閉じる', wallet_open: '財布の型紙づくりを開く', designClose: 'お知らせの帯を閉じる', designMore: 'お知らせの帯：詳しく', rejectBarClose: '保存できない知らせを閉じる', moveApply: '数値で動かす', ctx_open_btn: '機能ボタン（右クリックの代わり）'
  };
  /* 2026-12-20 事業主「英語のままだとわからない」：N's CAD 本体のボタン・窓の文言から付けた日本語名。JA に無いものだけ足す */
  var JA_MORE = { boot_new: '初めて開いた', boot_ret: '2回目以降に開いた', boot_nomark: '初めてかどうか分からない（印を残せない端末）', startTry: '見本をさわってみる', boot_bg: '裏のタブで開いた（画面に出ていない）', boot_prerender: 'ブラウザの先読みで開いた（画面に出ていない）', boot_shown: '裏で開いたあと、画面に出た', boot_open5m_fg: '開いて5分たった（画面に出ている）', boot_open5m_bg: '開いて5分たった（裏のまま）', boot_alive10s: '起動して10秒後も動いている', boot_alive60s: '起動して60秒後も動いている', boot_jserr: '画面でエラーが起きた（処理の失敗）', boot_jsrej: '画面でエラーが起きた（待っていた処理の失敗）', boot_rsFail: '前回の続きを読めなかった（直せなかった）', boot_rsLostTab: '前回の続きを直して読んだ：図面タブを1枚以上外した', findBtn: '機能を探す（🔍 探す）', findKey: '機能を探す（Ctrl+K）', findPick: '機能を探す：候補を選んだ', findNone: '機能を探す：見つからなかった', findClose: '機能を探す：閉じる', startOpen: '最初の入口：保存した図面を開く', tourHintBasics: '案内の帯：1分で作図を体験する', libMakeWallet: 'ライブラリ：財布・カード入れを作る', libMakeRing: 'ライブラリ：指輪を作る', libMakeCup: 'ライブラリ：カップを作る', libBuyPatterns: 'ライブラリ：作り方つきの型紙（PDF）を見る', tutPause: "チュートリアル：一時停止", tutSelf: "チュートリアル：自分でやる", tutStop: "チュートリアル：終了", tutPlay: "チュートリアル：再生", tutOpen: "チュートリアルを開く", rpNext: "ランダムパッチ：別の案", rpCompare: "ランダムパッチ：案を比べる", rpRebuild: "ランダムパッチ：穴を作りなおす", rcNext: "ランダム配色：別の案", rcCompare: "ランダム配色：案を比べる", rcResultClose: "ランダム配色の結果を閉じる", libPlace: "ライブラリ：図面に置く", lib_organize: "ライブラリの整理", libOrganize: "ライブラリの整理", sideToggle: "右のメニューを開く・閉じる", sideAll: "右のメニュー：← 一覧", saveAs: "名前を付けて保存", saveGallery: "ギャラリーに登録", saveSelected: "選んだ図形だけ保存", new: "新規", openPick: "ファイルを選んで開く", recentFilesClear: "最近のファイル一覧を消す", nestRun: "用紙に並べる：シミュレーション", nestApply: "用紙に並べる：配置する", nestBalance: "用紙に並べる：見映えを整える", nestByThick: "用紙に並べる：厚みごとに分ける", nestByColor: "用紙に並べる：色ごとに分ける", nestSaleFmt: "用紙に並べる：販売用の書式", imgImport: "下絵を取り込む", imgScale2pt: "下絵：2点で実寸合わせ", imgApplyDpi: "下絵：dpiで実寸に", imgRemove: "下絵を削除", traceInvert: "下絵なぞり：白線を拾う", tracePreview: "下絵なぞり：プレビュー", traceApply: "下絵なぞり：確定", traceClear: "下絵なぞり：消す", textEditOk: "文字の書き換え：決定", textEditCancel: "文字の書き換え：取り消し", textEditFont: "文字の書き換え：書体", gapFixBtn: "歯抜けの穴を補う", gapFixOk: "歯抜け：わざと空けた", gapFixClose: "歯抜けの知らせを閉じる", gap_fix: "歯抜けの穴を補う", gap_ok: "歯抜け：わざと空けた", checkHoles: "歯抜けの穴を探す", tourNext: "初回ツアー：次へ", tourSkipAlways: "初回ツアー：次から出さない", tourHintOpen: "「使い方を見る」を押した", tourHintClose: "「使い方を見る」を閉じた", startTour: "1分で使い方を見る", startClose: "最初の案内を閉じる", startBlank: "白紙から描く", startRecipe: "寸法を入れて自動で作る", recipeGenerate: "レシピ：生成", wbOpen: "財布の型紙づくりを開く", wbClose: "財布の型紙づくりを閉じる", wbView3d: "財布の型紙づくり：立体", wbDraw: "財布の型紙づくり：型紙を描く", wbViewOpen: "財布の型紙づくり：開いた姿", wbReset: "財布の型紙づくり：ひな形に戻す", walletOpen: "二つ折り財布の画面を開く", wsClose: "二つ折り財布の画面を閉じる", zoomActual: "実寸（等倍）表示", zoomActualCalib: "実寸を合わせる", actualCalibClose: "実寸合わせを閉じる", zoomIn: "拡大", threeView: "三面図", printOverlay: "印刷の割付線を表示", modHelpClose: "操作の補助を閉じる", showModHelp: "操作の補助を出す", carveOpen: "カービングを開く", carveClose: "カービングを閉じる", carveAskRun: "カービング：AIに描かせる", carveAskCopyText: "カービング：頼み文をコピー", carveAskCopyFrame: "カービング：枠の絵をコピー", carveAskKeyOpen: "カービング：鍵の設定", carveAskKeySave: "カービング：鍵を保存", carveAskKeyDel: "カービング：鍵を消す", carveAskPaste: "カービング：絵を貼り付け", carveFitIn: "カービング：絵をそのまま置く", carveAiIn: "カービング：AIの絵を置く", restoreMarks: "穴を工具の形に戻す", allDots: "穴を全部点に", selectedDots: "選んだ穴を点に", clearHoles: "穴を全部削除", clearPathHoles: "選んだ穴を削除", setDefaultTool: "工具を既定にする", addTool: "工具を登録", slantFlipNow: "菱目の向きを入れ替え", flipHoleSlant: "菱目の向きを入れ替え（線）", fbClose: "改善要望を閉じる", fbSend: "改善要望を送る", feedbackBtn: "改善要望を開く", splitLines: "交点で分断", drawDashed: "点線で描く", showDashed: "点線を表示", showSolid: "実線を表示", drawCheckMenu: "図面の点検", ckClose: "図面の点検を閉じる", regClose: "利用登録を閉じる", regCheck: "利用登録：確認できた", regSend: "利用登録：登録する", regConsent: "利用登録：同意", supRegister: "利用登録を開く", "of-close": "オフセットを閉じる", "of-run": "オフセット：実行", offsetSelRun: "選んだ図形をオフセット", adRun: "寸法をまとめて入れる", adClear: "自動の寸法を消す", closeHelp: "ヘルプを閉じる", helpPlay: "ヘルプ：やってみせる", help: "ヘルプ", shortcutsBtn: "ショートカット一覧", guideBtn: "図解ガイド", supClose: "応援の案内を閉じる", supportBtn: "応援する", lockClose: "有料版の案内を閉じる", zipper_tape_pick: "ファスナー：テープの線を選ぶ", zipper_tape_tw: "ファスナー：テープ幅", zipperGapPick: "ファスナー：すき間を線から取る", zipperAttPick: "ファスナー：付け位置を線から取る", zipper_std: "ファスナー：市販の長さ", zipper_pick: "ファスナー：始まりの端", zipperPick: "ファスナー：始まりの端", zipperMir: "ファスナー：上下反対", zipper_off: "ファスナー：元の線に戻す", zipperOff: "ファスナー：元の線に戻す", show_zipper: "ファスナーの絵を表示", showZipper: "ファスナーの絵を表示", pitch_fix: "ピッチのずれを直す", pitchFixBtn: "ピッチのずれを直す", pitchFitSel: "ピッチで割り切れるよう合わせる", aiPresetCheck: "AI相談：問題点を見て", aiPresetAllowance: "AI相談：縫い代は足りる？", rotateRun: "角度を入れて回す", removeLayer: "レイヤーを削除", addLayer: "レイヤーを追加", layerMove: "レイヤー：作図先へ移す", layerAll: "レイヤー：すべて表示", layerSolo: "レイヤー：作図先だけ", layerNewMove: "レイヤー：新しい層へ移す", layer_new_move: "レイヤー：新しい層へ移す", printFitDims: "印刷：1ページに収める", placeScale: "校正スケールを置く", exportLcc: ".lcc書き出し", exportColorZip: "色ごとにSVG（ZIP）", fdMake: "折り設計：断面を作る", fdFix: "折り設計：確定して投影", fdUnfold: "折り設計：展開図を作る", fdStitch: "折り設計：菱目ラインを描く", flowMake: "折りシミュレーション：断面を作る", flowFix: "折りシミュレーション：確定して投影", flowUnfoldPlan: "折りシミュレーション：展開図", flowStitch: "折りシミュレーション：菱目ライン", flowSection: "折りシミュレーション：表裏から断面", flowRefillPaper: "折りシミュレーション：リフィルを白く", flowPaint: "折りシミュレーション：断面に色", foldFlowClose: "折りシミュレーションを閉じる", lamSection: "貼り合わせの曲げ：断面を作る", patchEdgeBan: "パッチワーク：縁に菱目を置かない", patchFill: "パッチワーク：格子を作る", patchPreferNear: "パッチワーク：近い大きさ優先", patchKeepSize: "パッチワーク：大きさを調整しない", makeGrid: "パッチワーク：格子を作る", patchStitch: "パッチワーク：縫い穴も付ける", scaleApply: "拡大縮小する", scaleKeep: "拡大縮小：縦横比を保つ", phrasePlace: "定型句を置く", hwPlace: "市販金具を置く", hwPunchConfirm: "金具：号数を確定", hwPunchRevert: "金具：仮に戻す", voiceGo: "音声：実行", releaseClose: "更新履歴を閉じる", releaseMore: "更新履歴：それ以前", updateHistory: "更新履歴（更新の知らせから）", intrecciato: "編み込みの切り込み", intreOpen: "編み込みの切り込みを開く", intreRun: "編み込み：切り込みを作る", intreClose: "編み込みを閉じる", intrePair: "編み込み：相手のない切り込みは作らない", hdrMore: "上の帯：設定", ctxSimStitch: "ステッチの見え方", smoothJointsEven: "曲線のつなぎ目をなめらかに", multiTabTakeOver: "別タブ：このタブで続ける", roundAll: "全部の角を丸める", arrayApply: "並べて複製する", importClose: "読み込みの知らせを閉じる", vmRemove: "頂点を消す", vmShapeMenu: "頂点：図形のメニュー", group: "グループ化", copyBtn: "コピー（ボタン）", pasteBtn: "貼り付け（ボタン）", hidden_left: "隠れた図形もいっしょに動かす", hiddenLeftBtn: "隠れた図形もいっしょに動かす", centerOnX: "横だけ中央へ", moveCopy: "複製して動かす", mcpConnect: "AI連携：このタブをつなぐ", colorPickBtn: "色を選ぶ", boot_warned: "起動が遅い知らせが出た", gate_pattern: "財布の型紙（入口から）", wallet_pattern: "財布の型紙", select_outline: "外周を選ぶ", rack_box: "ディスプレイラック", pack_copy: "詰めて複製", info_holeshape: "情報：穴の形", pngEmpty: "PNG：空の図面で止まった", pdfEmpty: "PDF：空の図面で止まった", pngDone: "PNG書き出し", pdfDone: "PDF書き出し", restore_corner: "角を戻す" };
  for (var jk in JA_MORE) if (!JA[jk]) JA[jk] = JA_MORE[jk];
  /* 右クリック（ctx_〇〇）・カード（card_〇〇）の〇〇の名前 */
  var CTX_JA = { libCard: "型紙ライブラリ", open_btn: "開く", zipper: "ファスナーにする", stitch: "目打ち", fillet: "角を丸める", offsettool: "オフセット", foldsim_bifold: "折りシミュレーション（2つ折り）", foldsim_trifold: "折りシミュレーション（3つ折り）", patch: "パッチワーク", rpatch: "ランダムパッチワーク", rcolor: "ランダム配色", rsplit: "ピースを分けて保存", scaleCard: "拡大縮小", autoDimCard: "まとめて寸法", arrayCard: "並べて複製", mirror: "線対称", divide: "分割線", holeshape: "菱目・丸目をまとめて変える", recipeCard: "レシピ（自動設計）", nest: "用紙に並べる", textfont: "文字のフォントと大きさ", stitchCard: "目打ちの設定", infoCard: "情報", aiCard: "AI相談", colorCard: "塗りの色", binderCard: "リングバインダー", "center-y": "上下の中心だけ合わせる", imgCard: "下絵", mark: "目印", vertexCard: "頂点の編集", trim: "トリム", offset: "オフセット", layerCard: "レイヤー", dimAllSub: "寸法をまとめて自動", calcCard: "計算メモ", rpCutSub: "ランダムパッチ：切り方", outputCard: "出力", stitchMore: "目打ち：くわしく", toolEditorCard: "工具の登録", drawCard: "作図オプション", outMoreWhat: "出力：出すもの・保存先", outMorePrint: "出力：印刷・PDFの設定", outMoreLaser: "出力：レーザー・SVG・DXF", outMorePng: "出力：PNGの設定", outMorePack: "出力：詰めて複製", long_press: "長押し", center: "中心を合わせる", presetCard: "設定セット", unlink_lines: "線のつながりを外す", stitchsim: "縫い目を見る", diamond: "菱目だけ消す", arareCard: "あられ組木箱", rpHoleSub: "ランダムパッチ：縫い穴", move: "移動", layer_new: "新しいレイヤーへ", layer: "レイヤー", layerMore: "レイヤー：くわしく", lib: "ライブラリに登録", walletCard: "二つ折り財布", koma: "駒合わせ", rackCard: "ディスプレイラック", nestCustomBox: "用紙に並べる" };
  /* チュートリアルの名前（tut_〇〇・tutend_〇〇・tutleft_〇〇・tg_〇〇） */
  var TUT_JA = { unrollband: "丸めた帯をまっすぐに展開する", basics: "はじめての作図", stitch: "縫い穴を置く", pen: "ペン", output: "出力と校正", cushion: "クッション形", rcolor: "ランダム配色", draft: "写真から型紙の下書きを作る", designs: "自分の設計", shapes: "矩形・円弧・ベジェを描く", textdim: "文字と寸法を入れる", measure: "定規で測る・点線で描く", trim: "トリム", mark: "目印", transform: "コピー・回転・反転・拡大縮小", attach: "線に着ける・グループ化", lines: "1本に結合・交点で分断・直線に展開", holes: "縫い穴の直し", round: "丸め・面取り・オフセット", autodim: "寸法をまとめて自動で入れる", rpatch: "ランダムパッチワークとランダム配色", zipper: "線をファスナーの絵にする", linestyle: "線の色・線種・レイヤー", mirror: "線対称・対称チェック", tidy: "線の整理", hardware: "金具", paint: "革の色を塗る", layers: "レイヤーの表示・ロック", stitchloop: "四角の縫い線に、穴を一周打つ", numeric: "数字で正確に描く", layout: "数字で動かす・並べて複製・整列・中心合わせ", divide: "分割線", koma: "駒合わせ", holeshape: "菱目・丸目をまとめて変える", undo: "元に戻す・やり直し・削除", view: "画面の動かし方", save: "保存と開く・自動保存", stitchview: "縫い目を見る", textfont: "文字のフォント・大きさ・色", view3d: "3D で見る", library: "型紙・図形ライブラリから置く", wallet: "二つ折り財布の型紙を作る", nest: "用紙に並べる", stitchcount: "目打ちの並べ方", recipe: "レシピから自動設計", markshape: "目印の形", export: "書き出しと印刷", support: "困ったとき", vertex: "頂点の編集", binder: "リングバインダーの金具を置く", keys: "キー操作", select: "選択のしかた", linelen: "線の長さと角度を数字で決める", phrase: "定型句", gaps: "隙間を閉じる", center: "中心を合わせる", voice: "音声・言葉で描く", underlay: "下絵", carving: "カービングの図案を置く", ai: "AI 相談", ctxmenu: "右クリックメニューの使い方", texture: "革の質感", dimedit: "寸法線の直し方", rsplit: "ピースを分けて保存", laser: "レーザー加工機", video: "動画" };
  var BOOT_JA = { lt5s: '5秒未満', '5to20s': '5〜20秒', '20to60s': '20〜60秒', gt60s: '60秒以上' };
  var IDLE_JA = { lt10s: '10秒未満', '10to60s': '10〜60秒', '1to5m': '1〜5分', gt5m: '5分以上' };
  function nameOf(k) {
    if (JA[k]) return JA[k];
    var m;
    if ((m = /^ctx[_-](.+)$/.exec(k))) return '右クリック：' + (CTX_JA[m[1]] || JA[m[1]] || m[1]);
    if ((m = /^card_(.+)$/.exec(k))) return 'カードを開く：' + (CTX_JA[m[1]] || m[1]);
    if ((m = /^export:(.+)$/.exec(k))) return '書き出し：' + m[1];
    if ((m = /^boot_rsFix_(.+)$/.exec(k))) return '前回の続きを直して読んだ：外した物＝' + ({ shapes: '図形', holes: '縫い穴', paths: '縫い線の経路', fills: '塗り', parts: '部品', partLinks: '部品のつながり', seams: '縫い合わせ', layers: 'レイヤー', tools: '目打ちの道具', grids: '格子の記録', calcMemos: '計算メモ', dupHidden: '重なりの警告', settings: '図面の設定' }[m[1]] || m[1]);
    if ((m = /^boot_(.+)$/.exec(k)) && BOOT_JA[m[1]]) return '起動にかかった時間：' + BOOT_JA[m[1]];
    if ((m = /^idle_([mp])([tn])_(.+)$/.exec(k)) && IDLE_JA[m[3]]) return '操作せずに閉じた（' + (m[1] === 'm' ? 'スマホ' : 'PC') + (m[2] === 't' ? '・画面に触れただけ' : '') + '・' + IDLE_JA[m[3]] + '）';
    if ((m = /^tour_s(\d+)$/.exec(k))) return '初回ツアー：' + m[1] + '枚目を見た';
    if ((m = /^tour_skip(\d+)$/.exec(k))) return '初回ツアー：' + m[1] + '枚目で閉じた';
    if (k === 'tour_done') return '初回ツアー：最後まで見た';
    if ((m = /^tut_(.+)$/.exec(k))) return 'チュートリアル開始：' + (TUT_JA[m[1]] || m[1]);
    if ((m = /^tutend_(.+)$/.exec(k))) return 'チュートリアル完了：' + (TUT_JA[m[1]] || m[1]);
    if ((m = /^tutleft_(.+)$/.exec(k))) return 'チュートリアル途中でやめた：' + (TUT_JA[m[1]] || m[1]);
    if ((m = /^tg_(.+)$/.exec(k))) return '案内から選んだ：' + (TUT_JA[m[1]] || m[1]);
    if ((m = /^regShow_(.+)$/.exec(k))) return m[1].toUpperCase() + '：登録の窓で止まった';
    if ((m = /^(?:dshare_|boot_ds)(re_)?(.+)$/.exec(k))) {   /* 保存した図面を運営者へ送った結果（2026-12-25：届かない理由を追えるように） */
      var head = m[1] ? '図面の送り直し：' : '図面の送信：', r = m[2], h;
      if (r === 'sent') return head + '届いた'; if (r === 'sent_retry') return head + '届いた（送り方を変えて）'; if (r === 'dup') return head + '前と同じなので送らない';
      if (r === 'big') return head + '大きすぎて送れない'; if (r === 'empty') return head + '図形が無いので送らない'; if (r === 'drop') return head + '断られたので捨てた';
      if (r === 'error_net') return head + '届かない（通信できない）'; if ((h = /^error_h(\d+)$/.exec(r))) return head + '届かない（受け口が断った ' + h[1] + '）';
      return head + '届かない';
    }
    if ((m = /^tool_(.+)$/.exec(k))) return '道具：' + (TUT_JA[m[1]] || m[1]);
    return '';
  }
  var RELEASE_URL = '../nscad/data/release-notes.json', releases = null, relLoading = false, relErr = false;   /* N's CAD の公開日（公開版の更新履歴）。日ごとにまとめて、日別の推移に重ねる */
  var timer = null, running = false, win = 'm5', last = null, err = '', paused = false, mount = null, els = {}, inflight = false;
  /* 利用登録の名簿（番号 → お名前・区分）。管理画面のログインで覚えた管理パスワード（sessionStorage nsf_admin_key）で、admin_guard から読む。5分ごと・知らない番号が出たら1分おいて読み直す */
  var GUARD_URL = 'https://script.google.com/macros/s/AKfycbwzqQnnPluysWrt6rr53eq3LoOE3adXvmkiTVp-vvnr0bbrO1FMh25C9jJYtpX4qIr5/exec', PEOPLE_MS = 300000, PEOPLE_RETRY_MS = 60000;
  var people = {}, peopleAt = 0, peopleBusy = false, peopleErr = '';
  function adminKey() { try { return sessionStorage.getItem('nsf_admin_key') || ''; } catch (e) { return ''; } }
  function loadPeople(force) {
    var now = Date.now(); if (peopleBusy || (!force && now - peopleAt < (peopleErr ? PEOPLE_RETRY_MS : PEOPLE_MS))) return; var key = adminKey(); if (!key) { peopleErr = '管理パスワードが読めません（管理画面にログインし直してください）'; return; }
    peopleBusy = true; peopleAt = now;
    fetch(GUARD_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'ncadPeople', adminKey: key }) }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || j.ok !== true || !Array.isArray(j.people)) throw new Error(j && j.error || '形が違います'); var m = {}; j.people.forEach(function (x) { if (x && /^[0-9a-f]{8}$/.test(x.pid)) m[x.pid] = x; }); people = m; peopleErr = '';
    }).catch(function (e) { peopleErr = '登録者の名簿を読めません（' + (e && e.message || e) + '）'; }).then(function () { peopleBusy = false; if (last) render(); });
  }
  var KIND_JA = { s: '生徒', g: '一般', student: '生徒', general: '一般' };
  /* 名前の出し方（2026-11-24 事業主「番号だと誰かわからん」）：取り消した登録も名簿から名前を引いて「（取り消し済み）」を添える。名簿に無い番号は、そうと分かる書き方にする */
  function who(pid, c) { var p = people[pid]; return { name: p && p.name ? p.name + (p.revoked ? '（取り消し済み）' : '') : p ? '名前なしの登録（番号 ' + pid + '）' : '名簿にない番号（' + pid + '）', kind: KIND_JA[c] || (p && KIND_JA[p.kind]) || '区分なし', known: !!p }; }
  function kindBadge(kind) { var col = kind === '生徒' ? '#2f6f4f' : kind === '一般' ? '#8B5E3C' : kind === '自分' ? '#3a5a8c' : '#a08a74', bg = kind === '生徒' ? '#e3f3ea' : kind === '一般' ? '#f7ebdd' : kind === '自分' ? '#e6edf7' : '#f3efe9'; return el('span', 'display:inline-block;border-radius:999px;padding:0 7px;font-size:11px;color:' + col + ';background:' + bg + ';white-space:nowrap', kind); }

  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; }
  function markOwner() {   /* このタブを開いた端末を、作家の端末にする（N's CAD は、この印がある端末からは送らない） */
    var ok = false; try { localStorage.setItem(OPTOUT_KEY, '1'); ok = localStorage.getItem(OPTOUT_KEY) === '1'; window['ga-disable-' + GA_ID] = true; } catch (e) { /* 保存できない環境では印がつかない */ }
    return ok;
  }
  function isOwner() { try { return localStorage.getItem(OPTOUT_KEY) === '1'; } catch (e) { return false; } }
  function clock(t) { return new Date(t).toLocaleTimeString('ja-JP', { hour12: false, timeZone: 'Asia/Tokyo' }); }
  function ago(t, now) { var s = Math.max(0, Math.round((now - t) / 1000)); return s < 60 ? s + '秒前' : s < 3600 ? Math.floor(s / 60) + '分前' : Math.floor(s / 3600) + '時間前'; }

  function build() {
    mount = document.getElementById('ncadLiveMount'); if (!mount || mount.dataset.built) return !!mount;
    mount.dataset.built = '1'; mount.textContent = '';
    var head = el('div', 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px');
    head.appendChild(el('h2', 'margin:0;font-size:16px;color:#5C3D2E', '📡 N\'s CAD 利用モニタ（リアルタイム）'));
    els.status = el('span', 'font-size:12px;color:#8a6a4a'); head.appendChild(els.status);
    els.pause = el('button', 'margin-left:auto;background:#fff3e0;border:1px solid #eadccf;border-radius:999px;padding:4px 12px;font-size:12px;color:#8B5E3C;cursor:pointer', '⏸ 止める'); els.pause.type = 'button';
    els.pause.onclick = function () { paused = !paused; els.pause.textContent = paused ? '▶ 再開' : '⏸ 止める'; if (!paused) tick(); else status(); };
    head.appendChild(els.pause); mount.appendChild(head);
    els.owner = el('div', 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:#eef6ee;border:1px solid #b9d9b9;border-radius:8px;padding:8px 12px;font-size:12px;color:#2f5f2f;margin-bottom:12px');
    els.ownerText = el('span', '', ''); els.owner.appendChild(els.ownerText);
    els.ownerBtn = el('button', 'background:#fff;border:1px solid #b9d9b9;border-radius:999px;padding:3px 10px;font-size:11px;color:#2f5f2f;cursor:pointer', ''); els.ownerBtn.type = 'button';
    els.ownerBtn.onclick = function () { if (isOwner()) { try { localStorage.removeItem(OPTOUT_KEY); } catch (e) { /* 消せなくても続ける */ } } else markOwner(); ownerBanner(); };
    els.owner.appendChild(els.ownerBtn); mount.appendChild(els.owner);
    els.cards = el('div', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:14px'); mount.appendChild(els.cards);
    els.tabs = el('div', 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px');
    WINDOWS.forEach(function (w) { var b = el('button', '', w[1]); b.type = 'button'; b.dataset.win = w[0]; b.onclick = function () { win = w[0]; render(); }; els.tabs.appendChild(b); });
    mount.appendChild(els.tabs);
    els.rank = el('div', 'background:#fff;border:1px solid #eadccf;border-radius:12px;padding:12px 14px;margin-bottom:14px'); mount.appendChild(els.rank);
    els.hours = el('div', 'background:#fff;border:1px solid #eadccf;border-radius:12px;padding:12px 14px;margin-bottom:14px'); mount.appendChild(els.hours);
    els.people = el('div', 'background:#fff;border:1px solid #eadccf;border-radius:12px;padding:12px 14px;margin-bottom:14px'); mount.appendChild(els.people);   /* 登録した人ごと（生徒／一般）の今日の利用 */
    var rh = el('div', 'font-size:14px;font-weight:700;color:#5C3D2E;margin:0 0 6px', '直近の操作（新しい順）'); mount.appendChild(rh);
    els.recent = el('div', 'background:#fff;border:1px solid #eadccf;border-radius:12px;padding:6px 10px;margin-bottom:12px'); mount.appendChild(els.recent);
    mount.appendChild(el('p', 'font-size:11px;color:#8a6a4a;line-height:1.7;margin:0',
      '端末の印（4文字）は、N\'s CAD を開くたびに作り直す匿名のランダム文字の先頭だけです（氏名・図形・ファイル名は届きません）。同じ人でも、開き直すと別の印になります。利用登録（2026-11-24〜・最初に開いたとき）をした人は、印の代わりに区分（生徒・一般）とお名前で出ます。お名前は管理画面だけが名簿（admin_guard）から読み、中継に届くのは8字の番号と区分だけです。機能の名前は、ボタンの id など短い英数字そのままで、分かるものだけ日本語名を添えています。' +
      '作家の端末（上の緑の帯）の操作は、「自分」の印で直近の操作・登録した人ごとの表に出ますが、ランキング・人数・時間帯には数えません。いまの人数は、右下に出る「利用中」と同じ数です。時間帯は日本時間で、「開いた」は、その日に N\'s CAD の画面を開いた端末の数（同じ端末は1日1回）です。'));
    return true;
  }
  function ownerBanner() {
    if (!els.owner) return; var on = isOwner();
    els.owner.style.background = on ? '#eef6ee' : '#fdf0e3'; els.owner.style.borderColor = on ? '#b9d9b9' : '#ecc9a0'; els.owner.style.color = on ? '#2f5f2f' : '#8a4a1a';
    els.ownerText.textContent = on ? '✔ この端末は「作家の端末」として除外しています（この端末での N\'s CAD の操作は、GA4 には送られません。このモニタには「自分」の印で出ますが、回数・人数には入りません）。' : '⚠ この端末は除外していません（この端末での N\'s CAD の操作は、数えられます）。';
    els.ownerBtn.textContent = on ? '除外をやめる' : 'この端末を除外する';
  }
  function status() {
    if (!els.status) return;
    els.status.textContent = err ? '⚠ ' + err : paused ? '止めています' : last ? '● 5秒ごとに更新中（' + clock(last.now) + '）' : '読み込み中…';
    els.status.style.color = err ? '#b42318' : paused ? '#8a6a4a' : '#2f7a2f';
  }
  function card(label, value, note) {
    var c = el('div', 'background:#fff;border:1px solid #eadccf;border-radius:12px;padding:10px 12px');
    c.appendChild(el('div', 'font-size:11px;color:#8a6a4a', label)); c.appendChild(el('div', 'font-size:22px;font-weight:700;color:#5C3D2E;line-height:1.3', value)); if (note) c.appendChild(el('div', 'font-size:10px;color:#a08a74', note)); return c;
  }
  function render() {
    if (!build()) return; ownerBanner(); status(); if (!last) return;
    var d = last, w = d.windows[win] || {}, entries = Object.keys(w).map(function (k) { return [k, w[k]]; }).sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
    var total = entries.reduce(function (s, e) { return s + e[1]; }, 0);
    els.cards.textContent = '';
    els.cards.appendChild(card('いま開いている人数', String(d.online), '（利用中・作家の端末も含む）'));
    els.cards.appendChild(card('直近5分に操作した端末', String(d.users.m5), '匿名の印の数'));
    els.cards.appendChild(card('直近1時間に操作した端末', String(d.users.h1), '匿名の印の数'));
    els.cards.appendChild(card('選んだ期間の操作回数', String(total), WINDOWS.filter(function (x) { return x[0] === win; })[0][1]));
    Array.prototype.forEach.call(els.tabs.children, function (b) { var on = b.dataset.win === win; b.style.cssText = 'border-radius:999px;padding:5px 12px;font-size:12px;cursor:pointer;border:1px solid ' + (on ? '#8B5E3C' : '#eadccf') + ';background:' + (on ? '#8B5E3C' : '#fff') + ';color:' + (on ? '#fff' : '#8B5E3C'); });
    els.rank.textContent = '';
    els.rank.appendChild(el('div', 'font-size:14px;font-weight:700;color:#5C3D2E;margin-bottom:8px', '機能別のランキング（' + WINDOWS.filter(function (x) { return x[0] === win; })[0][1] + '・上位20）'));
    if (!entries.length) els.rank.appendChild(el('div', 'font-size:12px;color:#8a6a4a;padding:8px 0', 'この期間の記録はまだありません（作家の端末以外で、N\'s CAD の機能が使われると、ここに出ます）。'));
    var max = entries.length ? entries[0][1] : 1;
    entries.slice(0, 20).forEach(function (e, i) {
      var row = el('div', 'display:grid;grid-template-columns:1.8em minmax(120px,240px) 1fr 3.4em;gap:8px;align-items:center;font-size:12px;padding:3px 0');
      row.appendChild(el('span', 'color:#a08a74;text-align:right', String(i + 1)));
      var nm = el('span', 'color:#5C3D2E;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'); var ja = nameOf(e[0]); nm.textContent = ja || e[0]; nm.title = e[0] + (ja ? '（' + ja + '）' : ''); row.appendChild(nm);
      var bar = el('span', 'display:block;height:12px;background:#f5ece1;border-radius:6px;overflow:hidden'); var fill = el('span', 'display:block;height:100%;background:#c9a96e;width:' + Math.max(2, Math.round(e[1] / max * 100)) + '%'); bar.appendChild(fill); row.appendChild(bar);
      row.appendChild(el('span', 'text-align:right;font-weight:700;color:#5C3D2E', String(e[1]))); els.rank.appendChild(row);
    });
    renderHours(d);
    els.recent.textContent = '';
    if (!d.recent.length) els.recent.appendChild(el('div', 'font-size:12px;color:#8a6a4a;padding:8px 0', 'まだ操作の記録がありません。'));
    var unknown = false; renderPeople(d);
    d.recent.slice(0, 100).forEach(function (r) {   /* 2026-11-26 事業主「一人が長時間使うと他の方の履歴が見れないので、100件近くは残して」・前は30 */
      var row = el('div', 'display:grid;grid-template-columns:5.5em 4.2em 12em 1fr;gap:8px;font-size:12px;padding:3px 0;border-bottom:1px dashed #f0e6da;align-items:baseline');
      row.appendChild(el('span', 'color:#8a6a4a;font-variant-numeric:tabular-nums', clock(r.t))); row.appendChild(el('span', 'color:#a08a74', ago(r.t, d.now)));
      if (r.o) { var me = r.p ? who(r.p, r.c) : { name: '（未登録）', known: true }, mc = el('span', 'display:flex;gap:4px;align-items:baseline;min-width:0'); mc.appendChild(kindBadge('自分')); mc.appendChild(el('span', 'color:#3a5a8c;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', me.name)); row.appendChild(mc); if (!me.known) unknown = true; }   /* 作家の端末（2026-11-24 事業主「自分の操作も名前で出す」）。中継は回数・人数に入れていない */
      else if (r.p) { var w = who(r.p, r.c), cell = el('span', 'display:flex;gap:4px;align-items:baseline;min-width:0'); cell.appendChild(kindBadge(w.kind)); cell.appendChild(el('span', 'color:#5C3D2E;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', w.name)); row.appendChild(cell); if (!w.known) unknown = true; }
      else row.appendChild(el('span', 'color:#a08a74;font-family:monospace', r.id + ' 未登録')); var ja = nameOf(r.k); row.appendChild(el('span', 'color:#5C3D2E', ja ? ja + '　' + r.k : r.k)); els.recent.appendChild(row);
    });
    if (unknown) loadPeople(false);
  }
  /* 登録した人ごとの今日の利用（中継の people：番号ごとの今日・直近1時間の回数）。生徒／一般の人数と回数を上に出す */
  function renderPeople(d) {
    var box = els.people; if (!box) return; box.textContent = ''; var ps = d.people || {}, ids = Object.keys(ps).filter(function (k) { return ps[k].today > 0; });
    var tot = { '生徒': [0, 0], '一般': [0, 0], '区分なし': [0, 0] }; ids.forEach(function (k) { if (ps[k].o) return; var w = who(k, ps[k].c); tot[w.kind][0]++; tot[w.kind][1] += ps[k].today; });   /* 自分（作家の端末）は数えない */
    box.appendChild(el('div', 'font-size:14px;font-weight:700;color:#5C3D2E;margin-bottom:6px', '登録した人ごとの今日の利用（生徒・一般）'));
    box.appendChild(el('div', 'font-size:12px;color:#5C3D2E;margin-bottom:8px', '生徒 ' + tot['生徒'][0] + '人・' + tot['生徒'][1] + '回 ／ 一般 ' + tot['一般'][0] + '人・' + tot['一般'][1] + '回' + (tot['区分なし'][0] ? ' ／ 区分なし ' + tot['区分なし'][0] + '人' : '')));
    if (peopleErr) box.appendChild(el('div', 'font-size:11px;color:#b3541e;margin-bottom:6px', peopleErr + '。番号のまま出します。'));
    if (!ids.length) { box.appendChild(el('div', 'font-size:12px;color:#8a6a4a', '今日は、登録した人の操作はまだありません（登録前の端末は、下の「直近の操作」に「未登録」で出ます）。')); return; }
    ids.sort(function (a, b) { return ps[b].last - ps[a].last; }).forEach(function (k) {
      var e = ps[k], w = who(k, e.c); if (e.o) w = { name: w.name, kind: '自分' }; var row = el('div', 'display:grid;grid-template-columns:3.6em 1fr 5em 5em 5.5em;gap:8px;font-size:12px;padding:3px 0;border-bottom:1px dashed #f0e6da;align-items:baseline');
      row.appendChild(kindBadge(w.kind)); row.appendChild(el('span', 'color:#5C3D2E;font-weight:700', w.name)); row.appendChild(el('span', 'color:#5C3D2E;text-align:right', '今日 ' + e.today + '回'));
      row.appendChild(el('span', 'color:#8a6a4a;text-align:right', '1時間 ' + e.h1 + '回')); row.appendChild(el('span', 'color:#a08a74;text-align:right', ago(e.last, d.now))); box.appendChild(row);
    });
  }
  /* 時間帯別（日本時間）：中継が日ごとに数えた「開いた端末」「押した端末」「押した回数」を、選んだ窓の分だけ24時間に足す。5分・1時間の窓は、今日の分で見る */
  function dayKeyOf(t) { return new Date(t + 9 * 3600000).toISOString().slice(0, 10).replace(/-/g, ''); }
  function hoursOf(d) {
    var daily = d.daily || {}, keys = Object.keys(daily).sort(), i, set = {};
    if (win === 'd7') { for (i = 0; i < 7; i++) set[dayKeyOf(d.now - i * 86400000)] = 1; keys = keys.filter(function (k) { return set[k]; }); }
    else if (win !== 'all') keys = keys.filter(function (k) { return k === dayKeyOf(d.now); });
    var r = { v: [], u: [], visitors: 0, pressers: 0, real: 0, first: {}, days: keys.length };
    for (i = 0; i < 24; i++) { r.v.push(0); r.u.push(0); }
    keys.forEach(function (k) { var o = daily[k]; for (i = 0; i < 24; i++) { r.v[i] += o.v[i] || 0; r.u[i] += o.u[i] || 0; } r.visitors += o.visitors || 0; r.pressers += o.pressers || 0; r.real += o.real || 0; Object.keys(o.first || {}).forEach(function (f) { r.first[f] = (r.first[f] || 0) + o.first[f]; }); });
    return r;
  }
  function hourChart(title, values, color) {
    var wrap = el('div', 'margin:6px 0 12px'), max = Math.max.apply(null, values.concat([1]));
    wrap.appendChild(el('div', 'font-size:12px;color:#5C3D2E;margin-bottom:3px', title));
    var row = el('div', 'display:grid;grid-template-columns:repeat(24,minmax(0,1fr));gap:2px;align-items:end;height:64px;border-bottom:1px solid #eadccf');
    values.forEach(function (n, h) {
      var col = el('div', 'display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;font-size:9px;color:#8a6a4a'); col.title = h + '時台：' + n;
      if (n) col.appendChild(el('span', '', String(n))); col.appendChild(el('span', 'display:block;width:100%;background:' + color + ';border-radius:2px 2px 0 0;height:' + (n ? Math.max(3, Math.round(n / max * 44)) : 0) + 'px')); row.appendChild(col);
    });
    wrap.appendChild(row);
    var lab = el('div', 'display:grid;grid-template-columns:repeat(24,minmax(0,1fr));gap:2px;font-size:9px;color:#a08a74;text-align:center');
    for (var h = 0; h < 24; h++) lab.appendChild(el('span', '', h % 3 === 0 ? String(h) : ''));
    wrap.appendChild(lab); return wrap;
  }
  function renderHours(d) {
    if (!els.hours) return; els.hours.textContent = '';
    var label = WINDOWS.filter(function (x) { return x[0] === win; })[0][1], note = win === 'm5' || win === 'h1' ? '（5分・1時間の窓は「今日」の分）' : '';
    els.hours.appendChild(el('div', 'font-size:14px;font-weight:700;color:#5C3D2E;margin-bottom:4px', '時間帯別（日本時間）：開いた人のうち、何人が押したか'));
    if (!d.daily) { els.hours.appendChild(el('div', 'font-size:12px;color:#8a6a4a;padding:8px 0', '中継（Worker）が古い形のため、時間帯別はまだ出せません。')); return; }
    var h = hoursOf(d), since = d.hoursSince ? new Date(d.hoursSince).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: false }) : '';
    els.hours.appendChild(el('div', 'font-size:11px;color:#8a6a4a;margin-bottom:8px', label + note + '・時間帯別の記録は' + (since ? ' ' + since + ' ' : '') + 'から（それより前の分はありません。作家の端末は除く）'));
    var cards = el('div', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:8px');
    var multi = h.days > 1, rate = h.visitors ? Math.round(h.pressers / h.visitors * 100) + '%' : '―';
    cards.appendChild(card('開いた端末', String(h.visitors), multi ? '日ごとの合計（' + h.days + '日分）' : '画面を開いた端末の数'));
    cards.appendChild(card('そのうち何か押した端末', String(h.pressers), '押した割合 ' + rate));
    cards.appendChild(card('本格的に使った端末', String(h.real), '開いた端末のうち ' + (h.visitors ? Math.round(h.real / h.visitors * 100) + '%' : '―')));
    els.hours.appendChild(cards);
    els.hours.appendChild(breakdown(h));
    els.hours.appendChild(firstRank(h));
    if (!h.visitors) els.hours.appendChild(el('div', 'font-size:12px;color:#8a6a4a;padding:4px 0 8px', 'この期間は、作家の端末以外で N\'s CAD が開かれた記録がまだありません。'));
    els.hours.appendChild(hourChart('開いた端末（時間帯別・その日の初回）', h.v, '#c9a96e'));
    els.hours.appendChild(hourChart('押した回数（時間帯別）', h.u, '#8B5E3C'));
    els.hours.appendChild(weekChart(d));
    els.hours.appendChild(trendChart(d));
  }
  /* 「機能を足した公開」の判別：更新履歴の最初の1文（最初の「。」まで）に、足した・できるようにした等の言い回しがあり、直した・不具合等の言い回しが無いもの。実際の更新履歴121件で、機能追加と判別した29件は確認した範囲で全部が機能追加。判別できない言い回しの機能追加は「それ以外」に入る（取りこぼしあり） */
  var ADD_RE = /(足しました|追加しました|新設|作りました|できるようにしました|選べるようにしました|出せるようにしました|付けられるようにしました|使えるようにしました|増やしました|加えました|設けました|入れました)/;
  var FIX_RE = /(不具合|直しました|直し|修正|ずれ|戻しました|戻る|防ぎました|防ぐ|ならない|ならなかった|消えない|消えて|誤り|間違い|落ち|止まる|止まって|壊れ|効かな|出ない|出なかった|重なって|重ねて登録|効いて|不一致|揃えました|そろえました|統一|1つにしました)/;
  function isAddRelease(text) { var i = text.indexOf('。'), f = i < 0 ? text : text.slice(0, i + 1); return ADD_RE.test(f) && !FIX_RE.test(f); }
  /* 公開日（N's CAD の更新履歴）を読む：日付（日本時間）→ 公開の内容（時刻と最初の1行）の一覧。読めなくても、日別の推移の棒は出す */
  function loadReleases() {
    if (releases || relLoading) return; relLoading = true;
    fetch(RELEASE_URL, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
      var m = {}; ((j && j.releases) || []).forEach(function (x) { var t = String(x && x.date || ''); if (!/^\d{4}-\d{2}-\d{2}/.test(t)) return; var k = t.slice(0, 10).replace(/-/g, ''); var one = String((x.items || [])[0] || ''); (m[k] = m[k] || []).push({ add: isAddRelease(one), text: (t.slice(11, 16) + ' ' + one).slice(0, 70) }); });
      releases = m; relErr = false; if (last) render();
    }).catch(function () { relErr = true; if (last) render(); }).then(function () { relLoading = false; });
  }
  /* 日別の推移（直近35日・日本時間）：開いた端末と本格的に使った端末の棒に、N's CAD の公開の回数（▲）を重ねる。新しい版を出した日の前後で、使われ方が変わったかを見る */
  function trendChart(d) {
    var wrap = el('div', 'margin:14px 0 4px'), names = ['日', '月', '火', '水', '木', '金', '土'], daily = d.daily || {}, keys = Object.keys(daily).sort();
    wrap.appendChild(el('div', 'font-size:12px;color:#5C3D2E;margin-bottom:3px', '日別の推移（直近35日）と N\'s CAD の公開'));
    if (!keys.length) { wrap.appendChild(el('div', 'font-size:12px;color:#8a6a4a;padding:4px 0', 'まだ記録がありません。')); return wrap; }
    var today = dayKeyOf(d.now), toMs = function (k) { return Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8)); }, end = toMs(today), start = Math.max(toMs(keys[0]), end - 34 * 86400000), days = [];
    for (var t = start; t <= end; t += 86400000) { var dt = new Date(t), k = dt.toISOString().slice(0, 10).replace(/-/g, ''); days.push({ k: k, w: dt.getUTCDay(), md: (dt.getUTCMonth() + 1) + '/' + dt.getUTCDate(), o: daily[k] || { visitors: 0, real: 0 }, rel: (releases && releases[k]) || [] }); }
    var max = 1; days.forEach(function (x) { max = Math.max(max, x.o.visitors || 0, x.o.real || 0); });
    var n = days.length, cols = 'repeat(' + n + ',minmax(0,1fr))';
    var row = el('div', 'display:grid;grid-template-columns:' + cols + ';gap:2px;align-items:end;height:84px;border-bottom:1px solid #eadccf');
    days.forEach(function (x) {
      var col = el('div', 'display:flex;gap:1px;align-items:flex-end;justify-content:center;height:100%'), a = x.o.visitors || 0, b = x.o.real || 0;
      col.title = x.md + '（' + names[x.w] + '）開いた ' + a + '／本格的に使った ' + b + (x.rel.length ? '／公開 ' + x.rel.length + '回（機能を足した ' + x.rel.filter(function (r) { return r.add; }).length + '回）' : '');
      [[a, '#c9a96e'], [b, '#8B5E3C']].forEach(function (y) { col.appendChild(el('span', 'display:block;width:44%;border-radius:2px 2px 0 0;background:' + y[1] + ';height:' + (y[0] ? Math.max(3, Math.round(y[0] / max * 72)) : 0) + 'px')); });
      row.appendChild(col);
    });
    wrap.appendChild(row);
    var rel = el('div', 'display:grid;grid-template-columns:' + cols + ';gap:2px;font-size:9px;color:#b4561f;text-align:center;line-height:1.3;margin-top:2px');
    days.forEach(function (x) {
      var c = el('span', 'display:flex;flex-direction:column;align-items:center', ''), na = x.rel.filter(function (r) { return r.add; }).length, nr = x.rel.length - na;
      if (na) c.appendChild(el('span', 'color:#b4561f;font-weight:700', '★' + na)); if (nr) c.appendChild(el('span', 'color:#a08a74;font-weight:700', '▲' + nr));
      if (x.rel.length) c.title = x.md + ' の公開 ' + x.rel.length + '回（★＝機能を足した ' + na + '回）\n' + x.rel.slice().reverse().slice(0, 12).map(function (r) { return (r.add ? '★ ' : '') + r.text; }).join('\n'); rel.appendChild(c);
    });
    wrap.appendChild(rel);
    var lab = el('div', 'display:grid;grid-template-columns:' + cols + ';gap:2px;font-size:9px;color:#a08a74;text-align:center');
    days.forEach(function (x, i) { lab.appendChild(el('span', 'white-space:nowrap;overflow:visible', (i === 0 || i === n - 1 || x.w === 1) ? x.md : '')); }); wrap.appendChild(lab);
    wrap.appendChild(el('div', 'font-size:10px;color:#a08a74;margin-top:3px', '左の棒＝開いた端末（金）・右の棒＝本格的に使った端末（茶）・★＝機能を足した公開の回数・▲＝それ以外の公開（修正・調整など）の回数（触れると内容が出ます。機能を足したかは、更新履歴の最初の1文の言い回しで判別しているので、判別できない機能追加は ▲ に入ります）。' + (relErr ? '公開日を読み込めませんでした（棒だけ表示しています）。' : releases ? '' : '公開日を読み込み中…')));
    wrap.appendChild(compareChart(d, daily, keys));
    return wrap;
  }
  /* ★の前後1週間の比較：機能を足した公開（★）の日ごとに、前7日（D-7〜D-1）と後7日（D+1〜D+7）の「本格的に使った端末」の1日平均を並べる。公開した日そのものは入れない。記録の開始日（途中から）と今日（途中）は含めないので、前は「開始日の翌日以降の7日」、後は「7日が全部終わってから」比べる。前後の週に他の★が入っていれば注記する（どの公開の効果か切り分けられない） */
  function compareChart(d, daily, keys) {
    var wrap = el('div', 'margin:12px 0 4px'), DAY = 86400000, note = 'font-size:12px;color:#8a6a4a;padding:4px 0';
    var toMs = function (k) { return Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8)); }, keyOf = function (ms) { return new Date(ms).toISOString().slice(0, 10).replace(/-/g, ''); }, md = function (ms) { var t = new Date(ms); return (t.getUTCMonth() + 1) + '/' + t.getUTCDate(); };
    wrap.appendChild(el('div', 'font-size:12px;color:#5C3D2E;margin-bottom:3px', '機能を足した公開（★）の前後1週間の比較（本格的に使った端末の1日平均）'));
    if (!releases) { wrap.appendChild(el('div', note, relErr ? '公開日を読み込めないため、比べられません。' : '公開日を読み込み中…')); return wrap; }
    var startMs = toMs(d.hoursSince ? dayKeyOf(d.hoursSince) : keys[0]), todayMs = toMs(dayKeyOf(d.now));
    var stars = Object.keys(releases).filter(function (k) { return releases[k].some(function (r) { return r.add; }); }).sort(), starMs = stars.map(toMs);
    var avg = function (from) { var sum = 0; for (var i = 0; i < 7; i++) { var x = daily[keyOf(from + i * DAY)]; sum += (x && x.real) || 0; } return { sum: sum, real: sum / 7 }; };
    /* 偶然の範囲かの目安：前後7日の合計人数の差が、ばらつき（合計の平方根）の2倍を超えたら傾向あり。合計が10人に届かないときは判定しない。厳密な検定ではなく目印 */
    var verdict = function (a, b) { var n = a + b, df = b - a; if (n < 10) return { t: '判定できない（人数が少ない）', c: '#a08a74' }; if (Math.abs(df) > 2 * Math.sqrt(n)) return df > 0 ? { t: '増えた傾向', c: '#2e7d4f' } : { t: '減った傾向', c: '#b4561f' }; return { t: '差なし（偶然の範囲）', c: '#a08a74' }; };
    var rows = [], none = 0, waiting = 0;
    stars.forEach(function (k, i) {
      var ms = starMs[i];
      if (startMs >= ms - 7 * DAY) { none++; return; }   /* 前の1週間に、記録の無い（または途中からの）日が入る */
      var same = releases[k].filter(function (r) { return r.add; }).length, near = starMs.filter(function (m, j) { return j !== i && Math.abs(m - ms) <= 7 * DAY; }).length + (same - 1);
      var first = releases[k].filter(function (r) { return r.add; })[0].text.replace(/^\d{2}:\d{2} /, '');
      var left = (ms + 8 * DAY - todayMs) / DAY;   /* 後の7日が全部終わるまでの日数 */
      if (left > 0) waiting++;
      rows.push({ ms: ms, text: first, same: same, near: near, before: avg(ms - 7 * DAY), after: left > 0 ? null : avg(ms + DAY), left: left });
    });
    var ready = rows.length - waiting;
    if (!stars.length) { wrap.appendChild(el('div', note, '機能を足した公開（★）が、まだありません。')); return wrap; }
    wrap.appendChild(el('div', note, '比べられた ★ ' + ready + '件／あと数日で比べられる ★ ' + waiting + '件／前の1週間の記録がまだ無く比べられない ★ ' + none + '件（記録は ' + md(startMs) + ' から）。'));
    rows.slice().reverse().slice(0, 10).forEach(function (r) {
      var row = el('div', 'display:flex;flex-wrap:wrap;gap:2px 10px;align-items:baseline;font-size:12px;padding:4px 0;border-top:1px solid #f1e6d9');
      row.appendChild(el('span', 'flex:0 0 3.4em;color:#b4561f;font-weight:700', '★' + md(r.ms)));
      var tx = el('span', 'flex:1 1 200px;min-width:0;color:#5C3D2E;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', r.text + (r.near ? '（前後の週に他の★が ' + r.near + '回）' : '')); tx.title = r.text; row.appendChild(tx);
      row.appendChild(el('span', 'color:#5C3D2E;white-space:nowrap', '前 ' + r.before.real.toFixed(1) + '人／日'));
      if (r.after) {
        row.appendChild(el('span', 'color:#5C3D2E;white-space:nowrap', '後 ' + r.after.real.toFixed(1) + '人／日'));
        var df = r.after.real - r.before.real, v = verdict(r.before.sum, r.after.sum);
        row.appendChild(el('span', 'font-weight:700;white-space:nowrap;color:' + v.c, (df > 0.05 ? '＋' : df < -0.05 ? '－' : '±') + Math.abs(df).toFixed(1) + '　' + v.t));
      } else { row.appendChild(el('span', 'color:#a08a74;white-space:nowrap', '後 あと' + r.left + '日')); }
      wrap.appendChild(row);
    });
    wrap.appendChild(el('div', 'font-size:10px;color:#a08a74;margin-top:3px', '前＝公開日の前の7日・後＝公開日の翌日からの7日（公開日そのものは入れません）。人数が1日に数人ほどなので、差は偶然の範囲のことが多く、数週間ためて傾向として見てください。目印は、前後7日の合計人数の差がばらつき（合計の平方根）の2倍を超えたら「増えた／減った傾向」、合計が10人に届かなければ「判定できない」とする簡単な目安で、厳密な検定ではありません。機能を足した公開は、更新履歴の言い回しで判別しています（取りこぼしあり）。'));
    return wrap;
  }
  /* 最初に使った機能：本格的に使った端末ごとに、その日の最初の1つ（ツアーのスキップ・更新通知などの軽い操作は飛ばす）。多い順に上位10 */
  function firstRank(h) {
    var wrap = el('div', 'margin:4px 0 12px'), list = Object.keys(h.first || {}).map(function (k) { return [k, h.first[k]]; }).sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
    wrap.appendChild(el('div', 'font-size:12px;color:#5C3D2E;margin-bottom:3px', '最初に使った機能（本格的に使った端末ごとの、その日の最初の1つ・上位10）'));
    if (!list.length) { wrap.appendChild(el('div', 'font-size:12px;color:#8a6a4a;padding:4px 0', 'この期間は、本格的に使った端末がまだありません。')); return wrap; }
    var max = list[0][1];
    list.slice(0, 10).forEach(function (e, i) {
      var row = el('div', 'display:grid;grid-template-columns:1.8em minmax(120px,240px) 1fr 3.4em;gap:8px;align-items:center;font-size:12px;padding:2px 0'), ja = nameOf(e[0]);
      row.appendChild(el('span', 'color:#a08a74;text-align:right', String(i + 1)));
      var nm = el('span', 'color:#5C3D2E;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', ja || e[0]); nm.title = e[0] + (ja ? '（' + ja + '）' : ''); row.appendChild(nm);
      var bar = el('span', 'display:block;height:10px;background:#f5ece1;border-radius:5px;overflow:hidden'); bar.appendChild(el('span', 'display:block;height:100%;background:#8B5E3C;width:' + Math.max(2, Math.round(e[1] / max * 100)) + '%')); row.appendChild(bar);
      row.appendChild(el('span', 'text-align:right;font-weight:700;color:#5C3D2E', String(e[1]))); wrap.appendChild(row);
    });
    return wrap;
  }
  /* 開いた端末の内訳：開いただけ／軽い操作だけ（ツアーのスキップ・更新通知・前回の続きの確認・更新履歴）／本格的に使った */
  function breakdown(h) {
    var wrap = el('div', 'margin:4px 0 12px'), look = Math.max(0, h.visitors - h.pressers), light = Math.max(0, h.pressers - h.real), tot = Math.max(1, h.visitors);
    var parts = [['開いただけ', look, '#e3d6c4'], ['軽い操作だけ（ツアーのスキップ・更新通知など）', light, '#c9a96e'], ['本格的に使った', h.real, '#8B5E3C']];
    wrap.appendChild(el('div', 'font-size:12px;color:#5C3D2E;margin-bottom:3px', '開いた端末の内訳'));
    var bar = el('div', 'display:flex;height:16px;border-radius:8px;overflow:hidden;background:#f5ece1');
    parts.forEach(function (x) { if (x[1]) { var seg = el('span', 'display:block;height:100%;background:' + x[2] + ';width:' + (x[1] / tot * 100) + '%'); seg.title = x[0] + '：' + x[1]; bar.appendChild(seg); } });
    wrap.appendChild(bar);
    var lg = el('div', 'display:flex;gap:12px;flex-wrap:wrap;font-size:11px;color:#8a6a4a;margin-top:4px');
    parts.forEach(function (x) { var t = el('span', '', ''); t.appendChild(el('span', 'display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px;background:' + x[2])); t.appendChild(document.createTextNode(x[0] + ' ' + x[1])); lg.appendChild(t); });
    wrap.appendChild(lg); return wrap;
  }
  /* 曜日別（日本時間）：記録のある全部の日を曜日ごとに足し、1日あたりの平均で出す（その曜日の日数が違っても比べられる）。窓の選択には連動しない */
  function weekChart(d) {
    var names = ['日', '月', '火', '水', '木', '金', '土'], acc = names.map(function () { return { days: 0, v: 0, real: 0 }; });
    Object.keys(d.daily || {}).forEach(function (k) {
      var o = d.daily[k], w = new Date(Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8))).getUTCDay(); acc[w].days++; acc[w].v += o.visitors || 0; acc[w].real += o.real || 0;
    });
    var wrap = el('div', 'margin:6px 0 4px'); wrap.appendChild(el('div', 'font-size:12px;color:#5C3D2E;margin-bottom:3px', '曜日別（1日あたりの平均・記録のある全部の日）'));
    var avg = function (x, key) { return x.days ? Math.round(x[key] / x.days * 10) / 10 : 0; }, max = 0;
    acc.forEach(function (x) { max = Math.max(max, avg(x, 'v'), avg(x, 'real')); }); max = max || 1;
    var row = el('div', 'display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;align-items:end;height:84px;border-bottom:1px solid #eadccf');
    acc.forEach(function (x, i) {
      var col = el('div', 'display:flex;gap:3px;align-items:flex-end;justify-content:center;height:100%'), a = avg(x, 'v'), b = avg(x, 'real'); col.title = names[i] + '曜日（' + x.days + '日分）：開いた ' + a + '／本格的に使った ' + b;
      [[a, '#c9a96e'], [b, '#8B5E3C']].forEach(function (y) { var c = el('div', 'display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;font-size:9px;color:#8a6a4a;width:42%'); if (y[0]) c.appendChild(el('span', '', String(y[0]))); c.appendChild(el('span', 'display:block;width:100%;border-radius:2px 2px 0 0;background:' + y[1] + ';height:' + (y[0] ? Math.max(3, Math.round(y[0] / max * 58)) : 0) + 'px')); col.appendChild(c); });
      row.appendChild(col);
    });
    wrap.appendChild(row);
    var lab = el('div', 'display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;font-size:10px;color:#a08a74;text-align:center');
    acc.forEach(function (x, i) { lab.appendChild(el('span', '', names[i] + '（' + x.days + '日分）')); }); wrap.appendChild(lab);
    wrap.appendChild(el('div', 'font-size:10px;color:#a08a74;margin-top:3px', '左の棒＝開いた端末・右の棒＝本格的に使った端末'));
    return wrap;
  }
  function tick() {
    if (!running || paused || inflight) return; if (document.visibilityState === 'hidden') { schedule(); return; }
    inflight = true; var ctl = typeof AbortController === 'function' ? new AbortController() : null, to = ctl ? setTimeout(function () { ctl.abort(); }, 8000) : null;
    fetch(MONITOR_URL, { cache: 'no-store', signal: ctl ? ctl.signal : undefined }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
      if (!j || !j.windows || !Array.isArray(j.recent)) throw new Error('形が違います'); last = j; err = ''; render();
    }).catch(function (e) { err = '中継に接続できません（' + (e && e.name === 'AbortError' ? '時間切れ' : e && e.message || e) + '）。続けて試します。'; status(); })
      .then(function () { inflight = false; if (to) clearTimeout(to); schedule(); });
  }
  function schedule() { if (timer) clearTimeout(timer); if (running && !paused) timer = setTimeout(tick, err ? POLL_MS * 2 : POLL_MS); }
  document.addEventListener('visibilitychange', function () { if (running && !paused && document.visibilityState === 'visible') { if (timer) clearTimeout(timer); tick(); } });
  window.NCADLive = {
    start: function () { if (!build()) return; loadReleases(); loadPeople(true); if (!isOwner()) markOwner(); running = true; paused = false; if (els.pause) els.pause.textContent = '⏸ 止める'; ownerBanner(); status(); tick(); },
    stop: function () { running = false; if (timer) { clearTimeout(timer); timer = null; } },
    _state: function () { return { running: running, win: win, paused: paused, last: last, err: err }; }
  };
})();
