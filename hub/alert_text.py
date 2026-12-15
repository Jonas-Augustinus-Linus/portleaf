"""Localized, plain-text Telegram messages. Never include user memos, file names or RPC errors."""
import re
from decimal import Decimal

LANGS=('en','ko','fr','de','es')
TEXT={
 'sLocked':('Storage locked', '저장 보증금 잠금', 'Dépôts bloqués', 'Speicher gebunden', 'Depósito bloqueado'),
 'sUnlocked':('Storage unlocked', '저장 보증금 해제', 'Dépôts libérés', 'Speicher freigegeben', 'Depósito liberado'),
 'sRetained':('Of which withheld', '해제액 중 네트워크 귀속', 'Dont montant retenu', 'Davon einbehalten', 'Parte retenida'),
 'sMissing':('Storage data unavailable', '저장 내역 확인 불가', 'Dépôts indisponibles', 'Speicherdaten fehlen', 'Sin datos de depósitos'),
 'sends':('Gno → Solana','Gno → Solana','Gno → Solana','Gno → Solana','Gno → Solana'),
 'credits':('Return claim','반환 청구 등록','Créance de retour','Rückforderung','Registro de devolución'),
 'payouts':('Gno payout','Gno 지급','Versement sur Gno','Auszahlung auf Gno','Pago en Gno'),
 'pause':('Paused','중단','En pause','Pausiert','En pausa'),
 'noPause':('No pause flag','중단 표시 없음','Aucune pause signalée','Kein Pausensignal','Sin señal de pausa'),
 'bridgeTitle':('Mainnet · Gno flags only','메인넷 · Gno 중단 상태','Réseau principal · indicateurs Gno','Mainnet · Gno-Pausensignale','Red principal · señales de pausa en Gno'),
 'bridgeChanged':('Flag changed','중단 상태 변경','Indicateur modifié','Signal geändert','Cambio de señal'),
 'test':('Test transaction','테스트 거래','Transaction de test','Testtransaktion','Transacción de prueba'),
 'pin':('Enter this code in Portleaf only. Do not share it.','Portleaf에서만 인증번호를 입력하세요. 누구에게도 공유하지 마세요.',
        'Entrez ce code uniquement dans Portleaf. Ne le partagez pas.','Code nur in Portleaf eingeben. Nicht weitergeben.',
        'Introduce el código solo en Portleaf. No lo compartas.'),
 'stop':('Disconnected','연결 해제 완료','Déconnecté','Verbindung getrennt','Desconectado'),
 'ok':('Confirmed','성공','Confirmée','Bestätigt','Confirmada'),
 'fail':('Failed','실패','Échec','Fehlgeschlagen','Fallida'),
 'fees':('Fee','수수료','Frais','Gebühr','Comisión'),
 'paid':('Sent','보낸 금액','Envoyé','Gesendet','Enviado'),
 'received':('Received','받은 금액','Reçu','Erhalten','Recibido'),
 'amount':('Transfer','송금액','Virement','Überweisung','Transferencia'),
 'short':('Showing the latest 3 only','최신 3건만 표시합니다','3 plus récentes uniquement','Nur die letzten 3','Solo las últimas 3'),
 'results':('No matching transactions.','해당 거래가 없습니다.','Aucune transaction trouvée.','Keine passenden Transaktionen.','No hay transacciones.'),
 'enable':('Enable address alerts in Portleaf first.','먼저 Portleaf에서 주소 알림을 켜세요.',
           'Activez les alertes d’adresse dans Portleaf.','Zuerst Adressmeldungen in Portleaf aktivieren.',
           'Activa las alertas de dirección en Portleaf.'),
 'link':('Open Alerts in Portleaf to connect.','Portleaf 알림에서 연결하세요.','Connectez-vous via Alertes dans Portleaf.',
         'Unter Meldungen in Portleaf verbinden.','Abre Alertas en Portleaf para conectar.'),
 'connected':('This chat is already linked. Use /stop before pairing again.','이미 연결된 채팅입니다. 다시 연결하려면 /stop 으로 해제하세요.',
              'Discussion déjà liée. Envoyez /stop avant de réessayer.','Chat ist bereits verknüpft. Vor erneutem Koppeln /stop senden.',
              'Este chat ya está vinculado. Envía /stop antes de volver a conectar.'),
 'unavailable':('Data unavailable.','데이터를 조회할 수 없습니다.','Données indisponibles.','Daten nicht verfügbar.','Datos no disponibles.'),
 'last':('Last receipt','최근 영수증','Dernier reçu','Letzter Beleg','Último recibo'),
 'price':('GNOT price','GNOT 시세','Cours du GNOT','GNOT-Kurs','Precio de GNOT'),
 'delayed':('Delayed','지연','En retard','Verzögert','Con retraso'),
 'balance':('Balances','잔액','Soldes','Guthaben','Saldos'),
 'activity':('Network activity','체인 활동','Activité du réseau','Netzwerkaktivität','Actividad de la red'),
 'unlink':('Disconnect','연결 해제','Déconnecter','Trennen','Desconectar'),
 'blocks':('blocks','블록','blocs','Blöcke','bloques'),
 'tx':('transactions','거래','transactions','Transaktionen','transacciones'),
 'addresses':('addresses','참여 주소','adresses','Adressen','direcciones'),
}


def txt(lang,key):
    return TEXT[key][LANGS.index(lang) if lang in LANGS else 0]


def quantity(units):
    if not isinstance(units,str) or not re.fullmatch(r'[0-9]{1,20}',units):
        return '—'
    return format(Decimal(units)/1000000,'f')


def notice(row,lang,watch=None):
    state=txt(lang,'ok' if row['ok'] else 'fail')
    app=row['app']
    if not re.fullmatch('[a-zA-Z0-9_./-]{1,180}',app):app='Gno'
    if app.startswith('gno.land/'):app=app[9:]
    action=row['action'] if re.fullmatch('[A-Za-z_0-9]{1,64}',row['action']) else 'Call'
    if row['chain']=='dev':state=txt(lang,'test')+' · '+state
    lines=['Portleaf · '+row['chain']+' · '+state,'#'+str(row['height'])+' · '+app+' · '+action]
    fill=(row.get('checks') or {}).get('swap')
    coins=row.get('coins')
    if row['ok'] and fill and fill['from'] in ('WUGNOT','GNS') and fill['to'] in ('WUGNOT','GNS'):
        lines.append(quantity(fill['in'])+' '+fill['from']+' → '+quantity(fill['out'])+' '+fill['to'])
    elif row['ok'] and row['app'] in ('bank.send','gno.land/r/demo/portleaf/v1') and isinstance(coins,str) and re.fullmatch(r'[0-9]{1,19}ugnot',coins):
        k='amount'
        if watch and row.get('to')==watch and row.get('signer')!=watch:k='received'
        elif watch and row.get('signer')==watch and row.get('to')!=watch:k='paid'
        lines.append(txt(lang,k)+' · '+quantity(coins[:-5])+' GNOT')
    if row.get('fee') is not None:
        lines.append(txt(lang,'fees')+' · '+quantity(row['fee'])+' GNOT')
    storage=(row.get('checks') or {}).get('storage')
    if storage:
        for k,label in [('locked','sLocked'),('unlocked','sUnlocked'),('withheld','sRetained')]:
            if storage[k]!='0':lines.append(txt(lang,label)+' · '+quantity(storage[k])+' GNOT')
    elif row.get('format')=='portleaf.gno.v3':lines.append(txt(lang,'sMissing'))
    lines.append(row['hash'])
    return '\n'.join(lines)
