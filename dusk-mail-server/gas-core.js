// Dusk mail server core (Google Apps Script).
// Runs on Google's servers under the duskbrowser@gmail.com account.
// Actions: {action:"send", email} and {action:"verify", email, code}.

function duskJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function duskHash_(email, code) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email + ':' + code);
  var hex = '';
  for (var i = 0; i < raw.length; i++) {
    hex += ('0' + (raw[i] & 0xff).toString(16)).slice(-2);
  }
  return hex;
}

function duskCleanup_(props, now) {
  var keys = props.getKeys();
  var bucket = Math.floor(now / 3600000);
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i];
    if (key.indexOf('code:') === 0) {
      try {
        var rec = JSON.parse(props.getProperty(key));
        if (!rec || now > rec.expires) props.deleteProperty(key);
      } catch (err) {
        props.deleteProperty(key);
      }
    } else if (key.indexOf('rate:') === 0) {
      var parts = key.split(':');
      var keyBucket = Number(parts[parts.length - 1]);
      if (!keyBucket || Math.abs(bucket - keyBucket) > 2) props.deleteProperty(key);
    }
  }
}

function doGet() {
  return duskJson_({ ok: true, service: 'dusk-mail', time: new Date().toISOString() });
}

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var action = String(body.action || '');
    var email = String(body.email || '').trim().toLowerCase();
    if (body.key !== DUSK_CLIENT_KEY) {
      return duskJson_({ ok: false, error: 'Not allowed.' });
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) {
      return duskJson_({ ok: false, error: 'Enter a valid email first.' });
    }
    if (action === 'send') return duskSend_(email);
    if (action === 'verify') return duskVerify_(email, String(body.code || '').trim());
    return duskJson_({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return duskJson_({ ok: false, error: 'The Dusk mail server had a problem. Try again.' });
  }
}

function duskSend_(email) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (err) {
    return duskJson_({ ok: false, error: 'The Dusk mail server is busy. Try again in a moment.' });
  }
  var props = PropertiesService.getScriptProperties();
  try {
    var now = Date.now();
    var bucket = Math.floor(now / 3600000);
    var rateKey = 'rate:' + email + ':' + bucket;
    var rate = Number(props.getProperty(rateKey) || '0');
    if (rate >= DUSK_MAX_SENDS_PER_HOUR) {
      return duskJson_({ ok: false, error: 'Too many codes requested for this email. Wait an hour and try again.' });
    }
    var code = String(Math.floor(100000 + Math.random() * 900000));
    var record = { hash: duskHash_(email, code), expires: now + DUSK_CODE_TTL_MS, attempts: 0 };
    var built = buildVerificationEmail({ code: code, minutes: 10 });
    var logoBlob = Utilities.newBlob(Utilities.base64Decode(DUSK_LOGO_BASE64), 'image/png', 'dusk-logo.png');
    GmailApp.sendEmail(email, built.subject, built.text, {
      htmlBody: built.html,
      inlineImages: { dusklogo: logoBlob },
      name: 'Dusk Browser',
      replyTo: 'duskbrowser@gmail.com',
    });
    props.setProperty('code:' + email, JSON.stringify(record));
    props.setProperty(rateKey, String(rate + 1));
    duskCleanup_(props, now);
    return duskJson_({ ok: true, sent: true });
  } catch (err) {
    return duskJson_({ ok: false, error: 'Could not send the code. The Dusk sender mailbox may be offline.' });
  } finally {
    lock.releaseLock();
  }
}

function duskVerify_(email, code) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (err) {
    return duskJson_({ ok: false, error: 'The Dusk mail server is busy. Try again in a moment.' });
  }
  var props = PropertiesService.getScriptProperties();
  try {
    var key = 'code:' + email;
    var raw = props.getProperty(key);
    if (!raw) return duskJson_({ ok: false, error: 'That code did not match or has expired.' });
    var rec = JSON.parse(raw);
    if (!rec || Date.now() > rec.expires) {
      props.deleteProperty(key);
      return duskJson_({ ok: false, error: 'That code did not match or has expired.' });
    }
    if (rec.attempts >= DUSK_MAX_ATTEMPTS) {
      props.deleteProperty(key);
      return duskJson_({ ok: false, error: 'Too many wrong tries. Request a new code.' });
    }
    if (!/^\d{6}$/.test(code) || duskHash_(email, code) !== rec.hash) {
      rec.attempts += 1;
      props.setProperty(key, JSON.stringify(rec));
      return duskJson_({ ok: false, error: 'That code did not match or has expired.' });
    }
    props.deleteProperty(key);
    return duskJson_({ ok: true });
  } catch (err) {
    return duskJson_({ ok: false, error: 'That code did not match or has expired.' });
  } finally {
    lock.releaseLock();
  }
}
