(()=>{const $=id=>document.getElementById(id);async function session(action){const r=await fetch('/.netlify/functions/api',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','x-manager-password':$('password').value},body:JSON.stringify({action})});if(!r.ok)throw Error('Sesión no disponible (HTTP '+r.status+')');return (await r.json()).data;}
$('rememberSession').onclick=async()=>{try{await session('session_login');$('password').value='';$('status').textContent='Sesión recordada durante 30 días';}catch(e){$('status').textContent=e.message;}};
$('logoutSession').onclick=async()=>{try{await session('session_logout');$('password').value='';location.reload();}catch(e){$('password').value='';$('status').textContent=e.message;}};
session('session_status').then(x=>{if(x.persistent)$('status').textContent='Sesión recordada activa';}).catch(()=>{});
})();
