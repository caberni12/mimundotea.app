/* Android startup diagnostics; no personal information is logged. */
(function(){
 var bridge=window.AndroidVoice;
 if(!bridge||typeof bridge.startupError!=='function')return;
 window.addEventListener('error',function(e){
  if(e.target && e.target.tagName==='SCRIPT'){bridge.startupError('No se pudo cargar un archivo de la interfaz.');return;}
  if(!e.message)return;
  var detail=String(e.message||'Error desconocido').replace(/[\r\n]+/g,' ').slice(0,160);
  bridge.startupError('Error JavaScript: '+detail+' (linea '+(e.lineno||0)+', columna '+(e.colno||0)+').');
 },true);
 window.addEventListener('unhandledrejection',function(){bridge.startupError('Error al inicializar la interfaz.');});
})();
