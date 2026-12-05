/* POKADUEL V37.01 — isolated, hypothetical calculator; no storage or requests. */
(function(root){
 'use strict';
 function forecast(input){
  const read=(key,min,max)=>{const v=input[key];if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw new RangeError(key);return v;};
  const users=read('users',0,100000000), rewarded=read('rewarded',0,100),
    interstitial=read('interstitial',0,3), fill=read('fill',0,100)/100,
    rewardCPM=read('rewardCPM',0,1000), interCPM=read('interCPM',0,1000),
    days=30;
  const rewardImpressions=users*rewarded*fill*days,interImpressions=users*interstitial*fill*days;
  return {rewardImpressions,interImpressions,rewardRevenue:rewardImpressions*rewardCPM/1000,
    interRevenue:interImpressions*interCPM/1000,total:(rewardImpressions*rewardCPM+interImpressions*interCPM)/1000};
 }
 const dictionary={
 fr:['V37.01 · MONÉTISATION','TEST uniquement : aucune publicité réelle, aucun achat, aucun revenu généré. Les vies TEST restent disponibles.','Simulation de recettes sur 30 jours (hypothèses modifiables, non garanties, avant frais et taxes).','Joueurs actifs par jour','Demandes de pub volontaire / joueur / jour','Interstitiels potentiels / joueur / jour (0 par défaut, désactivés dans le jeu)','Taux de diffusion facturable supposé (%)','eCPM volontaire supposé (€)','eCPM interstitiel supposé (€)','Recettes volontaires estimées','Recettes interstitielles estimées','Total estimé sur 30 jours','Valeur invalide.','Premium et cosmétiques : étude uniquement, sans achat ni avantage en duel.'],
 en:['V37.01 · MONETIZATION','TEST only: no real ads, purchases or revenue. TEST lives remain available.','30-day revenue scenario (editable, hypothetical, before costs and taxes).','Daily active players','Rewarded ad requests / player / day','Potential interstitials / player / day (0 by default, disabled in game)','Assumed billable fill (%)','Assumed rewarded eCPM (€)','Assumed interstitial eCPM (€)','Estimated rewarded revenue','Estimated interstitial revenue','Estimated 30-day total','Invalid value.','Premium and cosmetics: planning only, no purchases or duel advantage.'],
 de:['V37.01 · MONETARISIERUNG','Nur TEST: keine echte Werbung, Käufe oder Einnahmen. TEST-Leben bleiben verfügbar.','30-Tage-Umsatzszenario (veränderbare Annahmen, vor Kosten und Steuern).','Täglich aktive Spieler','Freiwillige Werbeanfragen / Spieler / Tag','Mögliche Interstitials / Spieler / Tag (Standard 0, im Spiel deaktiviert)','Angenommene abrechenbare Auslieferung (%)','Angenommener eCPM freiwillig (€)','Angenommener Interstitial-eCPM (€)','Geschätzte freiwillige Werbeeinnahmen','Geschätzte Interstitial-Einnahmen','Geschätzte Summe für 30 Tage','Ungültiger Wert.','Premium und Kosmetik: nur Planung, keine Käufe oder Duellvorteile.'],
 es:['V37.01 · MONETIZACIÓN','Solo TEST: sin anuncios reales, compras ni ingresos. Las vidas TEST siguen disponibles.','Escenario de ingresos a 30 días (supuestos editables, antes de gastos e impuestos).','Jugadores activos al día','Solicitudes de anuncios voluntarios / jugador / día','Intersticiales potenciales / jugador / día (0 por defecto, desactivados en el juego)','Tasa de difusión facturable supuesta (%)','eCPM voluntario supuesto (€)','eCPM intersticial supuesto (€)','Ingresos voluntarios estimados','Ingresos intersticiales estimados','Total estimado a 30 días','Valor no válido.','Premium y cosméticos: solo planificación, sin compras ni ventajas en duelo.'],
 it:['V37.01 · MONETIZZAZIONE','Solo TEST: nessuna pubblicità reale, acquisto o ricavo. Le vite TEST restano disponibili.','Scenario ricavi a 30 giorni (ipotesi modificabili, prima di costi e imposte).','Giocatori attivi al giorno','Richieste di annunci volontari / giocatore / giorno','Interstiziali potenziali / giocatore / giorno (0 predefinito, disattivati nel gioco)','Tasso di erogazione fatturabile ipotizzato (%)','eCPM volontario ipotizzato (€)','eCPM interstiziale ipotizzato (€)','Ricavi volontari stimati','Ricavi interstiziali stimati','Totale stimato in 30 giorni','Valore non valido.','Premium e cosmetici: solo studio, nessun acquisto o vantaggio nel duello.'],
 pt:['V37.01 · MONETIZAÇÃO','Apenas TESTE: sem anúncios reais, compras ou receitas. As vidas TESTE continuam disponíveis.','Cenário de receitas a 30 dias (hipóteses editáveis, antes de custos e impostos).','Jogadores ativos por dia','Pedidos de anúncios voluntários / jogador / dia','Intersticiais potenciais / jogador / dia (0 por defeito, desativados no jogo)','Taxa de entrega faturável presumida (%)','eCPM voluntário presumido (€)','eCPM intersticial presumido (€)','Receita voluntária estimada','Receita intersticial estimada','Total estimado em 30 dias','Valor inválido.','Premium e cosméticos: apenas estudo, sem compras nem vantagem no duelo.']};
 function render(host,language){
  const t=dictionary[language]||dictionary.fr, doc=host.ownerDocument;
  const add=(tag,txt,parent=host)=>{const n=doc.createElement(tag);n.textContent=txt;parent.append(n);return n;};
  add('h3',t[0]);add('p',t[1]);add('p',t[2]);
  const form=add('form',''), fields={}, specs=[['users',1000,0,100000000,1],['rewarded',2,0,100,0.1],['interstitial',0,0,3,0.1],['fill',80,0,100,1],['rewardCPM',5,0,1000,0.1],['interCPM',3,0,1000,0.1]];
  form.addEventListener('submit',e=>e.preventDefault());
  for(const [i,[key,value,min,max,step]] of specs.entries()){
   const label=add('label',t[i+3],form),input=add('input','',label);
   input.type='number';input.min=min;input.max=max;input.step=step;input.value=value;input.required=true;
   fields[key]=input;
  }
  const output=add('p','',form);output.setAttribute('aria-live','polite');output.style.whiteSpace='pre-line';
  const currency=new Intl.NumberFormat(language||'fr',{style:'currency',currency:'EUR'});
  function update(){try{if(!form.checkValidity())throw Error('INVALID');const v=forecast(Object.fromEntries(Object.entries(fields).map(([k,n])=>[k,n.valueAsNumber])));output.textContent=t[9]+': '+currency.format(v.rewardRevenue)+'\n'+t[10]+': '+currency.format(v.interRevenue)+'\n'+t[11]+': '+currency.format(v.total);}catch(_){output.textContent=t[12];}}
  form.addEventListener('input',update);update();add('p',t[13]);
 }
 const api=Object.freeze({forecast,render});
 if(typeof module==='object'&&module.exports)module.exports=api;else root.PD3701=api;
})(typeof globalThis!=='undefined'?globalThis:this);
