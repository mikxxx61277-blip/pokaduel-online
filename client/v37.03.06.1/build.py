#!/usr/bin/env python3
"""Build the coordinated security candidate from the exact V37.03.06 TEST client."""
from pathlib import Path
import base64, re, hashlib, sys
src, out = map(Path, sys.argv[1:3])
raw = src.read_bytes()
assert hashlib.sha256(raw).hexdigest() == '525e11d8784420d04b193f3743635f673c18657025e37297929b3800586bd220', 'Unexpected base'
m = re.search(rb'(<script id="pd3408-game-source" type="application/octet-stream">)([A-Za-z0-9+/=]+)</script>', raw)
assert m
inner = base64.b64decode(m[2], validate=True).decode('utf-8')
outer = (raw[:m.start(2)] + raw[m.end(2):]).decode('utf-8')
def once(s, a, b):
    assert s.count(a) == 1, (a[:100], s.count(a))
    return s.replace(a, b, 1)
# The Solo client already transfers the authenticated session to the outer lobby.
# Only the outer client's room operations must carry invitation ID and device ID.
outer = once(outer, 'ctx.route(i,rpc)', 'ctx.route(i,rpc,device)')
outer = once(outer, 'route:async(i,rpc)=>{', 'route:async(i,rpc,device)=>{')
outer = once(outer, "if(!alphaRoom){if(!await alphaCall('create')||uid!==userId||!alphaRoom||alphaRoom.ranked||alphaRoom.game)return false;", "if(!alphaRoom){if(!await alphaCall('create',{inviteId:i.id,inviteDevice:device})||uid!==userId||!alphaRoom||alphaRoom.ranked||alphaRoom.game)return false;")
outer = once(outer, "if(!alphaRoom){if(!await alphaCall('join',{code:i.code})||uid!==userId||alphaRoom?.code!==i.code||alphaRoom.ranked)return false;}", "if(!alphaRoom){if(!await alphaCall('join',{code:i.code,inviteId:i.id,inviteDevice:device})||uid!==userId||alphaRoom?.code!==i.code||alphaRoom.ranked)return false;}")
# Opt-in only. Never create an existing profile or import a local profile automatically.
module = r'''/* V37.03.06.1 — optional fresh SOLO on same account; coordinated TEST activation only. */
const pd3703061SoloText={
 fr:['Créer mon profil Solo','Créer un profil Solo neuf sur ce compte ? Tes amis, duels, récompenses et points Elo multijoueurs seront conservés. Aucun autre compte ne sera associé.','Création non confirmée. Réessaie ou actualise.','Choisis d’abord un pseudo dans AMIS.'],
 en:['Create my Solo profile','Create a new Solo profile on this account? Your multiplayer friends, duels, rewards and Elo will be kept. No other account will be linked.','Creation not confirmed. Retry or refresh.','Choose a nickname in FRIENDS first.'],
 de:['Mein Solo-Profil erstellen','Ein neues Solo-Profil für dieses Konto erstellen? Freunde, Duelle, Belohnungen und Elo im Mehrspielermodus bleiben erhalten. Kein anderes Konto wird verknüpft.','Erstellung nicht bestätigt. Erneut versuchen oder aktualisieren.','Wähle zuerst einen Namen unter FREUNDE.'],
 es:['Crear mi perfil Solo','¿Crear un perfil Solo nuevo en esta cuenta? Se conservarán amigos, duelos, recompensas y Elo multijugador. No se vinculará otra cuenta.','Creación no confirmada. Reintenta o actualiza.','Elige primero un nombre en AMIGOS.'],
 it:['Crea il mio profilo Solo','Creare un nuovo profilo Solo su questo account? Amici, duelli, ricompense ed Elo multigiocatore saranno conservati. Nessun altro account sarà collegato.','Creazione non confermata. Riprova o aggiorna.','Scegli prima un nome in AMICI.'],
 pt:['Criar o meu perfil Solo','Criar um perfil Solo novo nesta conta? Amigos, duelos, recompensas e Elo multijogador serão mantidos. Nenhuma outra conta será associada.','Criação não confirmada. Tenta novamente ou atualiza.','Escolhe primeiro um nome em AMIGOS.']};
function pd3703061SoloLang(){return pd3703061SoloText[mpLanguage37008()]||pd3703061SoloText.fr;}
async function pd3703061OfferSolo(panel,uid){
 // Show the action only when the coordinated server advertises it.
 try{
  const r=await fetch('https://pokaduel-v3365-test.onrender.com/health',{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)}),d=await r.json();
  if(!r.ok||d.accountSecurityV3703061!==true||uid!==userId||!panel.isConnected||!el('launch').hidden)return;
 }catch(_){return;}
 if(panel.querySelector('[data-pd-solo-create-3703061]'))return;
 const b=document.createElement('button');b.type='button';b.setAttribute('data-pd-solo-create-3703061','1');b.textContent=pd3703061SoloLang()[0];
 b.onclick=async()=>{
  if(busy||uid!==userId||!el('launch').hidden)return;
  const tr=pd3703061SoloLang();if(!confirm(tr[1]))return;
  lock(true);b.disabled=true;
  try{
   const token=await renew();if(uid!==userId)throw Error('ACCOUNT_CHANGED');
   const r=await fetch('https://pokaduel-v3365-test.onrender.com/account/solo-create',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({confirm:'CREATE_NEW_SOLO',language:mpLanguage37008()}),signal:AbortSignal.timeout(15000),cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
   const d=await r.json();if(uid!==userId)return;
   if(!r.ok||!d.ok){status(d.error==='NAME_REQUIRED'?tr[3]:tr[2],'error');return;}
   await preview();
  }catch(_){if(uid===userId)status(tr[2],'error');}
  finally{if(uid===userId){b.disabled=false;lock(false);}}
 };
 panel.append(document.createElement('br'),b);
}
'''
outer = once(outer, 'async function preview(){', module + '\nasync function preview(){')
outer = once(outer, "Les statistiques privées sont liées au compte TEST.';return;}", "Les statistiques privées sont liées au compte TEST.';void pd3703061OfferSolo(panel,userId);return;}")
# Preserve base engine and only refresh version labels in the embedded document.
outer = outer.replace('37.03.06', '37.03.06.1')  # Avoid expanding internal numeric identifiers: those have no dots.
# Correct textual comment above (was explicitly .1 already).
outer = outer.replace('V37.03.06.1.1 — optional', 'V37.03.06.1 — optional')
inner = inner.replace('37.03.06','37.03.06.1')
marker = '<script id="pd3408-game-source" type="application/octet-stream">'
assert outer.count(marker)==1
out.write_bytes(outer.replace(marker,marker+base64.b64encode(inner.encode()).decode(),1).encode())
print(out, out.stat().st_size, hashlib.sha256(out.read_bytes()).hexdigest())
