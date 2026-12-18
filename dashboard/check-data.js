// Receipts from two disposable local Gno chains. No user sessions, keys,
// production transfers or personal documents. See examples/receipts.md.
export const data={
  "docs": {
    "receipt": {
      "invoice": {
        "id": 1,
        "status": "paid",
        "recipient": "g12kd0anm3g0e4633huzyd8fpf6q664euaq9x4n6",
        "ugnot": "2500000",
        "created": 1797619373,
        "expires": 1797705773,
        "file": "82f73efcb719b4fa9e5ab3b2a734f7aa",
        "revision": 1,
        "sha256": "652a96913ca8a1b6f514f586ce4d38810d4163c00c57eff99becdeaeea5dd906",
        "reference": "d03e0751c1fe9144dd9c8722bd7848ab6e3dd1c2b48f3058bdb73018715db1fd",
        "payer": "g1383u5gurc799q5jerj4fzyucl33qrxhwu5xc3y",
        "paid": 1797619376,
        "height": 13,
        "cancelled": 0
      },
      "network": "dev",
      "realm": "gno.land/r/demo/portleaf/v1",
      "height": 13,
      "hash": "uEEP42kIXNx3eyvwtyZt35/99uLLpA/FAwss4U24Pbc=",
      "hex": "b8410fe369085cdc777b2bf0b7266ddf9ffdf6e2cba40fc5030b2ce14db83db7",
      "time": "2026-12-18T18:42:56.332150299Z"
    },
    "first": "PORTLEAF DEMO · #018\nDeliverable: Gno.land icon set\nApproved quantity: 6\n결제 예제 · 아이콘 시안 수량은 윗줄 참조\n",
    "latest": "PORTLEAF DEMO · #018\nDeliverable: Gno.land icon set\nApproved quantity: 8\n결제 예제 · 아이콘 시안 수량은 윗줄 참조\n"
  },
  "media": {
    "receipt": {
      "invoice": {
        "id": 1,
        "status": "paid",
        "recipient": "g19fklc26ng2flju9tv8ehn8nm05q0zmd8sfs8sv",
        "ugnot": "2500000",
        "created": 1797619324,
        "expires": 1797705724,
        "file": "fafa60ef8438c908da89da492b24a814",
        "revision": 1,
        "sha256": "ae03b6b04ab1cf39a21d1be5a470e07ec79fab356c5c0e365411c9f56d8e648e",
        "reference": "be628fec13b2991b9ddec1e4d865bd7261ccd396162902f07b231a5857600d79",
        "payer": "g1a87hxr7jwguxu7umafjt0ypggrvf3kh9peg8rh",
        "paid": 1797619325,
        "height": 11,
        "cancelled": 0
      },
      "network": "dev",
      "realm": "gno.land/r/demo/portleaf/v1",
      "height": 11,
      "hash": "EsqKHbdjGZAR65B7QBsueIphtZXRpRtm7A2ZtB21k1Y=",
      "hex": "12ca8a1db763199011eb907b401b2e788a61b595d1a51b66ec0d99b41db59356",
      "time": "2026-12-18T18:42:05.739320179Z"
    },
    "size": 73037
  }
}

// Each row follows the language selector order.
export const langs=['en','ko','de','fr','es']
export const words={
  lang:["Language", "언어", "Sprache", "Langue", "Idioma"],
  app:["Receipt check", "영수증 확인", "Beleg prüfen", "Vérifier un reçu", "Verificar recibo"],
  badge:["Offline · Gno development chain", "오프라인 · Gno 개발 체인", "Offline · Gno-Entwicklungsnetz", "Hors ligne · Réseau Gno de développement", "Sin conexión · Red de desarrollo de Gno"],
  intro:["Which file did the buyer pay for?", "어느 파일에 결제했을까요?", "Welche Datei wurde bezahlt?", "Quel fichier a été payé ?", "¿Qué archivo se pagó?"],
  lead:["The supplier changed an order after requesting payment. Choose a version and compare its contents with the receipt.", "판매자가 결제를 요청한 뒤 주문서의 수량을 바꿨습니다. 아래에서 한 버전을 골라 영수증과 대조해 보세요.", "Nach der Zahlungsanfrage wurde die Menge in der Bestellung geändert. Wählen Sie eine Fassung zum Vergleich mit dem Beleg.", "La quantité de la commande a changé après la demande de paiement. Choisissez une version pour la comparer au reçu.", "La cantidad del pedido cambió después de solicitar el pago. Elige una versión para compararla con el recibo."],
  documents:["Order", "주문서", "Bestellung", "Commande", "Pedido"],
  media:["Video fingerprint", "영상 지문", "Video-Prüfsumme", "Empreinte vidéo", "Huella de vídeo"],
  sample:["Example", "예제", "Beispiel", "Exemple", "Ejemplo"],
  version:["Version", "버전", "Version", "Version", "Versión"],
  prior:["Original order", "처음 주문서", "Erste Fassung", "Commande initiale", "Pedido original"],
  later:["Revised order", "수정한 주문서", "Überarbeitete Fassung", "Commande modifiée", "Pedido actualizado"],
  qty:["icons", "개", "Symbole", "icônes", "iconos"],
  paid:["Test payment", "테스트 결제", "Testzahlung", "Paiement test", "Pago de prueba"],
  block:["Block", "블록", "Block", "Bloc", "Bloque"],
  receipt:["Saved request", "저장된 결제 요청", "Gespeicherte Anfrage", "Demande enregistrée", "Solicitud guardada"],
  press:["Select a file above to check it here.", "위에서 파일을 선택하면 여기에 비교 결과가 나옵니다.", "Wählen Sie oben eine Datei aus.", "Sélectionnez un fichier ci-dessus.", "Elige un archivo arriba."],
  match:["Matches the receipt", "영수증과 일치합니다", "Stimmt mit dem Beleg überein", "Correspond au reçu", "Coincide con el recibo"],
  fail:["Different from the receipt", "영수증과 다릅니다", "Weicht vom Beleg ab", "Diffère du reçu", "No coincide con el recibo"],
  yes:["Payment was made after the revision. The original request still points to six icons, version 1.", "수정 뒤에 결제했어도 요청에는 처음 고른 6개짜리 주문서가 연결돼 있습니다.", "Die Zahlung erfolgte nach der Änderung. Die Anfrage verweist weiter auf die erste Fassung mit sechs Symbolen.", "Le paiement a suivi la modification. La demande reste liée à la première commande de six icônes.", "Se pagó después del cambio. La solicitud sigue vinculada al pedido original de seis iconos."],
  no:["The two files have the same size. Changing 6 to 8 changed just one byte and the fingerprint no longer matches.", "두 파일의 크기는 같습니다. 6을 8로 바꾼 한 바이트 때문에 파일 지문이 달라졌습니다.", "Beide Dateien sind gleich groß. Der Wechsel von 6 auf 8 ändert ein einziges Byte und damit den Prüfwert.", "Les deux fichiers ont la même taille. En remplaçant 6 par 8, un seul octet a changé. L’empreinte diffère.", "Los archivos tienen el mismo tamaño. Al cambiar 6 por 8, cambió un solo byte y la huella ya no coincide."],
  vtitle:["Can a video stay on your device?", "영상을 보내지 않고 확인할 수 있을까요?", "Kann das Video auf dem Gerät bleiben?", "La vidéo peut-elle rester sur votre appareil ?", "¿Puede quedarse el vídeo en tu dispositivo?"],
  vlead:["The request includes only the video’s size and fingerprint in a small document. This example includes a separate copy of the original video.", "결제 요청에는 영상의 크기와 지문을 적은 작은 문서만 붙였습니다. 여기에는 대조용 원본 영상도 별도로 넣었습니다.", "Die Anfrage enthält ein kleines Dokument mit Videogröße und Prüfwert. Das Originalvideo liegt hier getrennt bei.", "La demande contient un petit document indiquant la taille et l’empreinte de la vidéo. L’original est fourni séparément ici.", "La solicitud solo lleva un documento con el tamaño y la huella del vídeo. El original se incluye por separado."],
  docBytes:["Fingerprint record", "지문 문서", "Prüfdokument", "Fiche d’empreinte", "Ficha de huella"],
  original:["Check original", "원본 대조", "Original prüfen", "Vérifier l’original", "Verificar original"],
  edit:["Change one byte", "한 바이트 바꿔 보기", "Ein Byte ändern", "Changer un octet", "Cambiar un byte"],
  vyes:["The video recreates the fingerprint recorded in the request. The fingerprint cannot restore a lost video.", "이 영상으로 다시 만든 지문 문서가 요청과 일치합니다. 지문만으로 원본을 복원할 수는 없습니다.", "Der Prüfwert stimmt. Ein verlorenes Video lässt sich aus dem Prüfwert allein nicht wiederherstellen.", "L’empreinte correspond. Elle ne permet pas de reconstituer une vidéo perdue.", "La huella coincide. No se puede recuperar un vídeo perdido a partir de la huella."],
  vno:["The changed copy fails the check. The original video is untouched.", "메모리 안에서 한 바이트를 바꾼 사본은 일치하지 않습니다. 원본 영상은 그대로입니다.", "Die veränderte Kopie stimmt nicht überein. Das Original bleibt unverändert.", "La copie modifiée ne correspond pas. L’original reste intact.", "La copia modificada no coincide. El vídeo original se conserva intacto."],
  compare:["Compare SHA-256 values", "SHA-256 비교", "SHA-256-Werte vergleichen", "Comparer les valeurs SHA-256", "Comparar valores SHA-256"],
  stored:["Saved", "저장값", "Gespeichert", "Valeur enregistrée", "Valor guardado"],
  calc:["Recomputed", "계산값", "Neu berechnet", "Valeur recalculée", "Valor recalculado"],
  note:["Two separate test ledgers were used. This page checks file contents and request fields locally. It cannot independently prove settlement or authorship. No requests leave this page.", "두 예제는 각각 별도의 시험 원장에서 실행했습니다. 이 페이지는 파일 내용과 요청 정보를 기기에서 대조합니다. 결제 확정이나 저작권은 별도로 확인해야 합니다. 외부로 전송하는 정보는 없습니다.", "Die Beispiele stammen aus zwei getrennten Testnetzen. Die Seite vergleicht Dateien und Anfragen lokal. Sie belegt weder die endgültige Zahlung noch die Urheberschaft. Es werden keine Daten gesendet.", "Les exemples proviennent de deux registres de test distincts. Ce contrôle local des fichiers et des demandes ne prouve ni le règlement définitif ni la qualité d’auteur. Aucune donnée ne quitte la page.", "Se usaron dos registros de prueba independientes. La comparación local de archivos y solicitudes no demuestra el pago definitivo ni la autoría. No se envía ningún dato."],
  err:["Open the downloaded HTML in a current browser to check the sample.", "다운로드한 HTML 파일을 최신 브라우저에서 열어 확인하세요.", "Öffnen Sie die HTML-Datei in einem aktuellen Browser.", "Ouvrez le fichier HTML dans un navigateur récent.", "Abre el archivo HTML en un navegador actualizado."],
  clear:["Start over", "처음부터", "Zurücksetzen", "Recommencer", "Reiniciar"],
  working:["Checking…", "확인 중…", "Prüfung läuft…", "Vérification…", "Verificando…"],
  example:["Example · Gno development chain", "예제 · Gno 개발 체인", "Beispiel · Gno-Entwicklungsnetz", "Exemple · Réseau Gno de développement", "Ejemplo · Red de desarrollo de Gno"],
  liveNote:["Two separate test ledgers. Calculations run on this device. The video example downloads a 73 kB sample. Matching files cannot independently prove settlement or authorship.", "두 예제는 각각 별도 시험 원장에서 실행했습니다. 대조는 이 기기에서 하며, 영상 예제를 열면 샘플 73 kB를 받습니다. 결제 확정과 저작권은 별도로 확인해야 합니다.", "Zwei getrennte Testnetze. Der Vergleich erfolgt lokal. Das Videobeispiel lädt 73 kB. Eine Übereinstimmung belegt weder die endgültige Zahlung noch die Urheberschaft.", "Deux registres de test distincts. Comparaison locale. L’exemple vidéo télécharge 73 ko. La correspondance ne prouve ni le règlement définitif ni la qualité d’auteur.", "Se usaron dos registros de prueba separados. La comparación es local. El ejemplo de vídeo descarga 73 kB. La coincidencia no demuestra el pago definitivo ni la autoría."],
  create:["Try a test payment", "테스트 결제 해보기", "Testzahlung ausprobieren", "Essayer un paiement test", "Probar un pago de prueba"],
  back:["Back to the guide", "시작 안내로", "Zur Anleitung", "Retour au guide", "Volver a la guía"],
  play:["Play silent clip (3s)", "무음 영상 재생 (3초)", "Stumm abspielen (3 s)", "Lire la vidéo muette (3 s)", "Reproducir sin sonido (3 s)"],
  pause:["Pause", "일시 정지", "Pause", "Pause", "Pausar"],
  loading:["Loading sample…", "샘플을 불러오는 중…", "Beispiel wird geladen…", "Chargement de l’exemple…", "Cargando ejemplo…"],
  retry:["Could not load the sample. Select a version to retry.", "샘플을 불러오지 못했습니다. 대조할 항목을 누르면 다시 시도합니다.", "Beispiel nicht verfügbar. Wählen Sie eine Variante für einen neuen Versuch.", "Exemple indisponible. Choisissez une version pour réessayer.", "No se pudo cargar el ejemplo. Elige una versión para volver a intentarlo."],
  mismatch:["The sample failed its integrity check.", "예제 데이터가 저장된 지문과 다릅니다.", "Die Prüfsumme des Beispiels stimmt nicht.", "L’empreinte de l’exemple ne correspond pas.", "La huella del ejemplo no coincide."]
}
