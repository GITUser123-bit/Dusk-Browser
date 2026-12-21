// Dusk profile picker logic. Runs in the picker window only.
// Cards open profiles; the three-dot menu renames, changes the picture,
// opens, or deletes (asking first). Guest mode opens a temporary
// profile. "Show on startup" is saved in the registry.
(function () {
  'use strict';

  var api = window.duskPicker;
  var cardsEl = document.getElementById('cards');
  var guestBtn = document.getElementById('guestBtn');
  var showStartup = document.getElementById('showStartup');
  var modal = document.getElementById('modal');
  var modalTitle = document.getElementById('modalTitle');
  var modalBody = document.getElementById('modalBody');
  var modalActions = document.getElementById('modalActions');
  var noticeEl = document.getElementById('notice');
  var markEl = document.getElementById('mark');

  var state = { profiles: [], showOnStartup: true, lastProfileId: null };
  var openMenu = null;
  var noticeTimer = null;

  const FALLBACK_ICON =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

  function notice(text) {
    noticeEl.textContent = text;
    noticeEl.hidden = false;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () { noticeEl.hidden = true; }, 3200);
  }

  function initials(name) {
    var letters = String(name || '?')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(function (word) { return word.charAt(0).toUpperCase(); })
      .join('');
    return letters || '?';
  }

  function subLine(profile) {
    if (profile && profile.account) return 'Signed in as ' + profile.account;
    if (profile && profile.id === state.lastProfileId) return 'Last opened';
    return 'Local profile';
  }

  function avatarHtml(profile) {
    if (profile && profile.avatar) {
      var safe = String(profile.avatar).replace(/"/g, '&quot;');
      return '<img src="' + safe + '" alt="" draggable="false" onerror="this.remove()" />';
    }
    return initials(profile ? profile.name : '?');
  }

  function render() {
    cardsEl.textContent = '';
    closeMenu();
    state.profiles.forEach(function (profile) {
      var card = document.createElement('div');
      card.className = 'picker-card';
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', 'Open ' + profile.name);

      var dots = document.createElement('button');
      dots.className = 'picker-dots';
      dots.type = 'button';
      dots.textContent = '…';
      dots.setAttribute('aria-label', 'Profile options for ' + profile.name);
      dots.addEventListener('click', function (event) {
        event.stopPropagation();
        toggleMenu(profile, dots, card);
      });

      var avatar = document.createElement('div');
      avatar.className = 'picker-avatar';
      avatar.style.background = profile.color || '#B9A3FF';
      avatar.innerHTML = avatarHtml(profile);

      var name = document.createElement('div');
      name.className = 'picker-name';
      name.textContent = String(profile.name || '').trim().split(/\s+/)[0] || profile.name;

      card.appendChild(dots);
      card.appendChild(avatar);
      card.appendChild(name);

      card.addEventListener('click', function () { openProfile(profile.id); });
      card.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openProfile(profile.id);
        }
      });

      cardsEl.appendChild(card);
    });

    var add = document.createElement('div');
    add.className = 'picker-card picker-add';
    add.tabIndex = 0;
    add.setAttribute('role', 'button');
    add.setAttribute('aria-label', 'Add a profile');
    add.innerHTML =
      '<div class="picker-add-plus" aria-hidden="true">+</div>' +
      '<div class="picker-name">Add</div>' +
      '<div class="picker-sub">New space, new colours</div>';
    add.addEventListener('click', openAddModal);
    add.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openAddModal();
      }
    });
    cardsEl.appendChild(add);

    showStartup.checked = Boolean(state.showOnStartup);
  }

  function openProfile(id) {
    api.invoke('picker:open-profile', { id: id }).catch(function (error) {
      notice(error && error.message ? error.message : 'Could not open that profile.');
    });
  }

  function closeMenu() {
    if (openMenu && openMenu.parentNode) openMenu.parentNode.removeChild(openMenu);
    openMenu = null;
  }

  function toggleMenu(profile, anchor, card) {
    if (openMenu) { closeMenu(); return; }
    var menu = document.createElement('div');
    menu.className = 'picker-menu';
    menu.setAttribute('role', 'menu');

    var items = [
      { label: 'Open', action: function () { openProfile(profile.id); } },
      { label: 'Rename', action: function () { openRenameModal(profile); } },
      { label: 'Change picture', action: function () { openAvatarModal(profile); } },
      { label: 'Delete', danger: true, action: function () { openDeleteModal(profile); } },
    ];

    items.forEach(function (item) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = item.label;
      if (item.danger) btn.className = 'is-danger';
      btn.addEventListener('click', function (event) {
        event.stopPropagation();
        closeMenu();
        item.action();
      });
      menu.appendChild(btn);
    });

    document.body.appendChild(menu);
    openMenu = menu;

    var rect = anchor.getBoundingClientRect();
    var menuWidth = 184;
    var left = Math.max(8, Math.min(rect.right - menuWidth + 10, window.innerWidth - menuWidth - 8));
    menu.style.left = left + 'px';
    menu.style.top = (rect.bottom + 4) + 'px';
  }

  document.addEventListener('click', function (event) {
    if (openMenu && !openMenu.contains(event.target)) closeMenu();
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      closeMenu();
      closeModal();
    }
  });

  function showModal(title, bodyHtml, actions) {
    modalTitle.textContent = title;
    modalBody.innerHTML = bodyHtml;
    modalActions.textContent = '';
    actions.forEach(function (action) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'picker-btn' + (action.kind ? ' ' + action.kind : '');
      btn.textContent = action.label;
      btn.addEventListener('click', function () { action.onClick(); });
      modalActions.appendChild(btn);
    });
    modal.hidden = false;
    var first = modalBody.querySelector('input[type="text"]');
    if (first) first.focus();
  }

  function closeModal() {
    modal.hidden = true;
    modalBody.innerHTML = '';
  }

  modal.addEventListener('click', function (event) {
    if (event.target === modal) closeModal();
  });

  function field(label, inputHtml) {
    return '<div class="picker-field"><label>' + label + '</label>' + inputHtml + '</div>';
  }

  function openAddModal() {
    var verifiedEmail = '';
    var verifyKind = '';

    showModal(
      'Add a profile',
      '<p class="picker-modal-sub">Add a name, and an email if you want to link an account. A linked email must be verified first.</p>' +
        field('Name', '<input id="newName" type="text" placeholder="Name" maxlength="60" />') +
        field('Email (optional)', '<input id="newEmail" type="text" placeholder="name@example.com" maxlength="120" />') +
        '<div id="verifyArea" class="picker-verify"></div>' +
        field('Picture (optional)', '<div class="picker-avatar-row">' +
          '<div class="picker-avatar-preview" id="avatarPreview" style="background:#B9A3FF">?</div>' +
          '<label class="picker-file-btn">Choose picture<input id="avatarFile" type="file" accept="image/*" hidden /></label>' +
          '<button id="avatarClear" type="button" class="picker-file-btn">Use letter</button></div>'),
      [
        { label: 'Cancel', onClick: closeModal },
        {
          label: 'Add profile',
          kind: 'primary',
          onClick: async function () {
            var nameEl = document.getElementById('newName');
            var name = (nameEl.value || '').trim();
            if (!name) { notice('Give the profile a name first.'); nameEl.focus(); return; }
            var email = (document.getElementById('newEmail').value || '').trim();
            if (email && verifiedEmail.toLowerCase() !== email.toLowerCase()) {
              notice('Verify the email first.');
              return;
            }
            var avatar = avatarPreview.dataset.value || '';
            try {
              // Do not push locally: the main process already sent the
              // fresh list via picker-state, so pushing here doubled it.
              await api.invoke('picker:create', {
                name: name,
                avatar: avatar,
                account: verifiedEmail.toLowerCase() === email.toLowerCase() ? email : '',
              });
              closeModal();
              notice('Profile added.');
            } catch (error) {
              notice(error && error.message ? error.message : 'Could not add the profile.');
            }
          },
        },
      ]
    );

    var nameInput = document.getElementById('newName');
    var emailInput = document.getElementById('newEmail');
    var verifyArea = document.getElementById('verifyArea');
    var preview = document.getElementById('avatarPreview');
    preview.innerHTML = initials(nameInput.value || '?');
    nameInput.addEventListener('input', function () {
      if (!preview.dataset.value) preview.innerHTML = initials(nameInput.value || '?');
    });

    function setStatus(text) {
      var el = document.getElementById('verifyStatus');
      if (el) el.textContent = text;
    }

    function renderStartButton() {
      verifiedEmail = '';
      verifyKind = '';
      verifyArea.innerHTML =
        '<button id="verifyStart" type="button" class="picker-btn">Verify email</button>' +
        '<div id="verifyStatus" class="picker-verify-status"></div>';
      document.getElementById('verifyStart').addEventListener('click', startVerify);
    }

    function renderCodeStep(kind) {
      verifyKind = kind;
      verifyArea.innerHTML =
        '<div id="verifyQrWrap" class="picker-verify-qr" hidden>' +
          '<img id="verifyQr" alt="QR code" width="116" height="116" />' +
          '<div class="picker-verify-key"><strong>Manual key</strong><div id="verifyKey"></div></div>' +
        '</div>' +
        '<div class="picker-verify-row">' +
          '<input id="verifyCode" type="text" placeholder="6-digit code" maxlength="6" aria-label="6-digit code" />' +
          '<button id="verifySubmit" type="button" class="picker-btn primary">Verify</button>' +
        '</div>' +
        '<div class="picker-verify-alt"><button id="verifyEmailInstead" type="button" class="picker-link-btn">Send code by email instead</button></div>' +
        '<div id="verifyStatus" class="picker-verify-status"></div>';
      document.getElementById('verifySubmit').addEventListener('click', submitVerify);
      document.getElementById('verifyCode').addEventListener('keydown', function (event) {
        if (event.key === 'Enter') submitVerify();
      });
      var altBtn = document.getElementById('verifyEmailInstead');
      if (altBtn) {
        if (kind === 'google') {
          altBtn.addEventListener('click', startEmailInstead);
        } else {
          document.querySelector('.picker-verify-alt').hidden = true;
        }
      }
    }

    async function startEmailInstead() {
      var email = (emailInput.value || '').trim();
      var altBtn = document.getElementById('verifyEmailInstead');
      if (altBtn) altBtn.disabled = true;
      setStatus('Sending code…');
      try {
        await api.invoke('picker:accounts:email:start', { email: email });
        renderCodeStep('email');
        setStatus('A 6-digit code was sent to ' + email + '. Enter it below.');
        document.getElementById('verifyCode').focus();
      } catch (error) {
        if (altBtn) altBtn.disabled = false;
        setStatus(error && error.message ? error.message : 'Could not send the code.');
      }
    }

    function resetVerifyOnEdit() {
      if (verifiedEmail) verifiedEmail = '';
      verifyKind = '';
      renderStartButton();
    }

    emailInput.addEventListener('input', resetVerifyOnEdit);

    async function startVerify() {
      var email = (emailInput.value || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setStatus('Enter a valid email first.');
        emailInput.focus();
        return;
      }
      var google = /@gmail\.com$|@googlemail\.com$/i.test(email);
      var btn = document.getElementById('verifyStart');
      btn.disabled = true;
      btn.textContent = google ? 'Preparing…' : 'Sending…';
      try {
        if (google) {
          var result = await api.invoke('picker:accounts:google:start', { email: email });
          renderCodeStep('google');
          var qrWrap = document.getElementById('verifyQrWrap');
          qrWrap.hidden = false;
          document.getElementById('verifyQr').src = result.qrDataUrl;
          document.getElementById('verifyKey').textContent = result.secret;
          setStatus('Scan the QR code or add the manual key in Google Authenticator. Or send a code by email.');
          document.getElementById('verifyCode').focus();
        } else {
          await api.invoke('picker:accounts:email:start', { email: email });
          renderCodeStep('email');
          setStatus('A 6-digit code was sent to ' + email + '. Enter it below.');
          document.getElementById('verifyCode').focus();
        }
      } catch (error) {
        setStatus(error && error.message ? error.message : 'Could not start verification.');
        btn.disabled = false;
        btn.textContent = 'Verify email';
      }
    }

    async function submitVerify() {
      var email = (emailInput.value || '').trim();
      var code = (document.getElementById('verifyCode').value || '').trim();
      var btn = document.getElementById('verifySubmit');
      btn.disabled = true;
      btn.textContent = 'Checking…';
      try {
        await api.invoke(verifyKind === 'google' ? 'picker:accounts:google:verify' : 'picker:accounts:email:verify', { email: email, code: code });
        verifiedEmail = email;
        verifyArea.innerHTML = '<div class="picker-verify-ok">Email verified. You can add the profile now.</div>';
      } catch (error) {
        btn.disabled = false;
        btn.textContent = 'Verify code';
        setStatus(error && error.message ? error.message : 'Verification failed.');
      }
    }

    renderStartButton();

    var fileInput = document.getElementById('avatarFile');
    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        preview.dataset.value = String(reader.result || '');
        preview.innerHTML = '<img src="' + preview.dataset.value + '" alt="" />';
      };
      reader.readAsDataURL(file);
    });
    document.getElementById('avatarClear').addEventListener('click', function () {
      preview.dataset.value = '';
      preview.innerHTML = initials(nameInput.value || '?');
    });
  }

  function openRenameModal(profile) {
    showModal(
      'Rename profile',
      '<p class="picker-modal-sub">One short name is enough.</p>' +
        field('Name', '<input id="renameName" type="text" maxlength="60" value="' +
          String(profile.name).replace(/"/g, '&quot;') + '" />'),
      [
        { label: 'Cancel', onClick: closeModal },
        {
          label: 'Save name',
          kind: 'primary',
          onClick: async function () {
            var value = (document.getElementById('renameName').value || '').trim();
            if (!value) { notice('Give the profile a name first.'); return; }
            try {
              await api.invoke('picker:rename', { id: profile.id, name: value });
              await refresh();
              closeModal();
            } catch (error) {
              notice(error && error.message ? error.message : 'Could not rename the profile.');
            }
          },
        },
      ]
    );
  }

  function openAvatarModal(profile) {
    showModal(
      'Change picture',
      '<p class="picker-modal-sub">Use a picture, or go back to the letter circle.</p>' +
        field('Picture', '<div class="picker-avatar-row">' +
          '<div class="picker-avatar-preview" id="avatarPreview" style="background:' +
          (profile.color || '#B9A3FF') + '">' + avatarHtml(profile) + '</div>' +
          '<label class="picker-file-btn">Choose picture<input id="avatarFile" type="file" accept="image/*" hidden /></label>' +
          '<button id="avatarClear" type="button" class="picker-file-btn">Use letter</button></div>'),
      [
        { label: 'Cancel', onClick: closeModal },
        {
          label: 'Save picture',
          kind: 'primary',
          onClick: async function () {
            var preview = document.getElementById('avatarPreview');
            var value = preview.dataset.value !== undefined && preview.dataset.value !== null
              ? preview.dataset.value
              : (profile.avatar || '');
            try {
              await api.invoke('picker:set-avatar', { id: profile.id, avatar: value });
              await refresh();
              closeModal();
            } catch (error) {
              notice(error && error.message ? error.message : 'Could not change the picture.');
            }
          },
        },
      ]
    );

    var preview = document.getElementById('avatarPreview');
    preview.dataset.value = profile.avatar || '';
    var fileInput = document.getElementById('avatarFile');
    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        preview.dataset.value = String(reader.result || '');
        preview.innerHTML = '<img src="' + preview.dataset.value + '" alt="" />';
      };
      reader.readAsDataURL(file);
    });
    document.getElementById('avatarClear').addEventListener('click', function () {
      preview.dataset.value = '';
      preview.innerHTML = initials(profile.name);
    });
  }

  function openDeleteModal(profile) {
    showModal(
      'Delete this profile?',
      '<p class="picker-modal-sub">“' + String(profile.name).replace(/</g, '&lt;') +
        '” and its local data will be removed from this computer. This cannot be undone.</p>',
      [
        { label: 'Cancel', onClick: closeModal },
        {
          label: 'Delete profile',
          kind: 'danger',
          onClick: async function () {
            try {
              await api.invoke('picker:delete', { id: profile.id });
              await refresh();
              closeModal();
              notice('Profile deleted.');
            } catch (error) {
              notice(error && error.message ? error.message : 'Could not delete the profile.');
            }
          },
        },
      ]
    );
  }

  async function refresh() {
    state = await api.invoke('picker:state', {});
    render();
  }

  guestBtn.addEventListener('click', function () {
    api.invoke('picker:open-guest', {}).catch(function (error) {
      notice(error && error.message ? error.message : 'Could not open guest mode.');
    });
  });

  showStartup.addEventListener('change', async function () {
    try {
      state.showOnStartup = await api.invoke('picker:set-show-on-startup', { value: showStartup.checked });
      notice(showStartup.checked ? 'Picker will show at startup.' : 'Last profile will open at startup.');
    } catch (error) {
      notice(error && error.message ? error.message : 'Could not save that choice.');
    }
  });

  api.onEvent(function (message) {
    if (message && message.type === 'picker-state') {
      state = message.payload;
      render();
    }
    if (message && message.type === 'picker-icon') {
      markEl.src = message.payload || FALLBACK_ICON;
    }
    if (message && message.type === 'picker-error') {
      notice(message.payload || 'Something went wrong.');
    }
  });

  if (api.invoke) {
    api.invoke('picker:state', {}).then(function (next) {
      state = next;
      render();
    }).catch(function () { render(); });
  }
})();
