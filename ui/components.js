// UI presentation only. State is explicit, never inferred from clinical values.
const STATES=new Set(['neutral','success','warning','error']);
export function setStatus(element,message,state='neutral'){
 if(!STATES.has(state))throw new Error('Unbekannter UI-Status');
 element.dataset.state=state;
 element.textContent=message;
}
export function initShell(){
 const skip=document.getElementById('skip-main');
 skip.addEventListener('click',()=>document.getElementById('main').focus());
 const dialog=document.getElementById('help');
 let trigger=null;
 document.querySelectorAll('[data-help]').forEach(button=>{
  button.addEventListener('click',()=>{trigger=button;});
 });
 dialog.addEventListener('close',()=>{if(trigger?.isConnected&&!trigger.closest('[hidden]'))trigger.focus();trigger=null;});
}
