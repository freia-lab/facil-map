'use strict';
let managedUser=null,accountFormBusy=false;

function openPassword(){
 const form=$('#password-form');form.reset();$('#password-error').textContent='';
 const forced=Boolean(state.session?.must_change_password);
 $('#password-description').textContent=forced?'Change your temporary password before editing the map. Enter the temporary password as your current password.':'Enter your current password and choose a new one.';
 $('#password-cancel').textContent=forced?'Sign out':'Cancel';
 if(!$('#password-dialog').open)$('#password-dialog').showModal();
 $('input[name=current_password]',form).focus();
}

const identity07=renderIdentity;
renderIdentity=function(){
 identity07();const s=state.session,name=s?.username,accounts=state.config?.auth_mode==='accounts';
 $('#identity-btn').textContent=name?(accounts?name+' · Account':name+' · Sign out'):'Sign in to edit';
 $('#manage-users-btn').hidden=!(accounts&&s?.is_admin);
 if(name&&accounts&&s.must_change_password&&!$('#password-dialog').open)openPassword();
};

async function syncAccountSession(){
 state.session=await api('/session');renderIdentity();
 if(!state.session?.username){
  state.edit=false;state.explicitEdit=false;updateToolbar();renderMap();
  for(const id of ['account-dialog','users-dialog','password-dialog'])$('#'+id).close();
  $('#password-form').reset();$('#user-form').reset();
 }
}

async function loadUsers(){
 $('#users-error').textContent='';
 try{
  const result=await api('/admin/users');
  $('#users-list').replaceChildren(...result.users.map(user=>el('div',{class:'user-row'},
   el('div',{},el('strong',{},user.username),el('small',{},(user.role==='admin'?'Administrator':'Editor')+' · '+(user.active?'Active':'Inactive')+(user.must_change_password?' · Password change required':''))),
   el('button',{type:'button',class:'secondary',onclick:()=>editUser(user)},'Manage'))));
 }catch(e){$('#users-error').textContent=e.message;}
}

function editUser(user=null){
 if(accountFormBusy)return;
 managedUser=user;const form=$('#user-form');form.reset();form.hidden=false;
 $('#user-form-title').textContent=user?'Manage '+user.username:'Add user';
 const username=$('input[name=username]',form);username.value=user?.username||'';username.readOnly=false;
 $('select[name=role]',form).value=user?.role||'editor';
 $('input[name=active]',form).checked=user?user.active:true;$('input[name=active]',form).disabled=!user;
 $('input[name=password]',form).required=!user;
 $('#temporary-password-label').firstChild.textContent=user?'Reset password (optional)':'Temporary password';
 $('#temporary-password-hint').textContent=user?'Leave blank to keep the current password. A reset or account change signs this user out on all devices.':'Give this temporary password to the user. They must change it at their first sign-in.';
 $('#user-form-error').textContent='';username.focus();form.scrollIntoView({block:'nearest'});
}

async function saveUser(e){
 e.preventDefault();if(accountFormBusy)return;
 const form=e.target,old=managedUser,data=new FormData(form),password=data.get('password');
 const body={username:data.get('username'),role:data.get('role'),active:$('input[name=active]',form).checked};
 if(old){body.version=old.version;body.new_username=body.username;body.username=old.username;}if(password)body.password=password;
 const submit=$('button[type=submit]',form);
 accountFormBusy=true;for(const control of $$('input,select,button',form))control.disabled=true;
 try{
  if(old&&old.active&&!body.active&&!await confirmNear(submit,'Deactivate '+old.username+'? Their current sessions will stop working. Their map contributions will remain.',{title:'Deactivate account?',accept:'Deactivate',cancel:'Cancel'}))return;
  await api('/admin/users',{method:old?'PUT':'POST',body});
  form.reset();form.hidden=true;managedUser=null;toast(old?'Account updated.':'Account created. A password change is required at first sign-in.');
  await syncAccountSession();if(state.session?.is_admin)await loadUsers();else $('#users-dialog').close();
 }catch(error){$('#user-form-error').textContent=error.message;}
 finally{accountFormBusy=false;for(const control of $$('input,select,button',form))control.disabled=false;}
}

const bind07=bindEvents;
bindEvents=function(){
 bind07();
 $('#settings-btn').onclick=()=>$('#settings-dialog').showModal();$('#settings-close').onclick=()=>$('#settings-dialog').close();
 const previousIdentity=$('#identity-btn').onclick;
 $('#identity-btn').onclick=()=>{
  if(!state.session?.username||state.config.auth_mode!=='accounts')return previousIdentity();
  $('#account-name').textContent=state.session.username+(state.session.is_admin?' · Administrator':' · Editor');
  $('#account-dialog').showModal();
 };
 $('#account-close').onclick=()=>$('#account-dialog').close();
 $('#sign-out-btn').onclick=async()=>{await previousIdentity();if(!state.session?.username)$('#account-dialog').close();};
 $('#change-password-btn').onclick=()=>{$('#account-dialog').close();openPassword();};
 $('#password-cancel').onclick=async()=>{
  if(state.session?.must_change_password){await previousIdentity();if(!state.session?.username){$('#password-dialog').close();$('#password-form').reset();}}
  else{$('#password-dialog').close();$('#password-form').reset();}
 };
 $('#password-dialog').addEventListener('cancel',e=>{
  if(state.session?.must_change_password)e.preventDefault();else $('#password-form').reset();
 });
 $('#password-form').onsubmit=async e=>{
  e.preventDefault();const form=e.target,data=new FormData(form),button=$('button[type=submit]',form);button.disabled=true;$('#password-error').textContent='';
  try{
   state.session=await api('/account/password',{method:'POST',body:{current_password:data.get('current_password'),new_password:data.get('new_password'),confirm_password:data.get('confirm_password')}});
   form.reset();$('#password-dialog').close();renderIdentity();toast('Password changed. Other sessions have been signed out.');
  }catch(err){$('#password-error').textContent=err.message;}
  finally{button.disabled=false;}
 };
 $('#manage-users-btn').onclick=()=>{$('#account-dialog').close();$('#user-form').hidden=true;$('#users-dialog').showModal();loadUsers();};
 $('#users-close').onclick=()=>{if(accountFormBusy)return;$('#users-dialog').close();$('#user-form').reset();};
 $('#users-dialog').addEventListener('cancel',e=>{if(accountFormBusy)e.preventDefault();else $('#user-form').reset();});
 $('#reload-users-btn').onclick=()=>{if(!accountFormBusy){$('#user-form').hidden=true;loadUsers();}};
 $('#new-user-btn').onclick=()=>editUser();$('#user-form').onsubmit=saveUser;
 $('#user-form-cancel').onclick=()=>{$('#user-form').hidden=true;$('#user-form').reset();};
 // Refresh server-enforced account/session state without disturbing an object draft.
 setInterval(async()=>{
  if(document.hidden||!state.session?.username||state.config?.auth_mode!=='accounts')return;
  try{await syncAccountSession();}catch{/* Keep the draft intact during a network interruption. */}
 },30000);
};

