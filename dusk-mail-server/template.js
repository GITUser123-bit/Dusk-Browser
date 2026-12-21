// Dusk verification email template.
// Plain JS on purpose: this file is used by Node (nodemailer tests) and is also
// inlined into Code.gs for Google Apps Script (the "export" keyword is stripped).

export function buildVerificationEmail({ code, minutes }) {
  const safeCode = String(code || '').replace(/[^0-9]/g, '');
  const digits = safeCode.split('');
  const expires = String(Number(minutes) || 10);
  const subject = 'Your Dusk verification code';
  const preheader = 'Your Dusk verification code is ' + safeCode + '. It expires in ' + expires + ' minutes.';

  const digitCells = digits
    .map(function (digit) {
      return (
        '<td style="padding:0 5px;">' +
          '<div style="width:54px;height:72px;line-height:72px;background:#272235;border:1px solid #43395c;border-radius:16px;' +
            'font-family:Inter,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;font-size:38px;font-weight:800;color:#ffffff;text-align:center;">' +
            digit +
          '</div>' +
        '</td>'
      );
    })
    .join('');

  const html =
    '<!DOCTYPE html>' +
    '<html lang="en" xmlns="http://www.w3.org/1999/xhtml">' +
    '<head>' +
      '<meta charset="utf-8" />' +
      '<meta name="viewport" content="width=device-width, initial-scale=1" />' +
      '<meta name="color-scheme" content="dark light" />' +
      '<meta name="supported-color-schemes" content="dark light" />' +
      '<title>' + subject + '</title>' +
      '<style>' +
        "@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;800&display=swap');" +
        'body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}' +
        'table{border-collapse:collapse;}' +
        'img{border:0;outline:none;text-decoration:none;display:block;}' +
        '@media (max-width:480px){.dusk-code div{width:44px!important;height:62px!important;line-height:62px!important;font-size:30px!important;}}' +
      '</style>' +
    '</head>' +
    '<body style="margin:0;padding:0;background-color:#0d0d10;">' +
      '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#0d0d10;font-size:1px;line-height:1px;">' + preheader + '</div>' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#0d0d10;">' +
        '<tr><td align="center" style="padding:36px 16px;">' +
          '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background-color:#18181c;border:1px solid #2b2b33;border-radius:28px;overflow:hidden;">' +
            '<tr><td style="height:5px;line-height:5px;font-size:0;background-color:#B9A3FF;background-image:linear-gradient(90deg,#B9A3FF 0%,#8ADDD2 100%);">&nbsp;</td></tr>' +
            '<tr><td style="padding:36px 40px 8px 40px;">' +
              '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
                '<td width="56" valign="middle" style="width:56px;">' +
                  '<img src="cid:dusklogo" alt="Dusk Browser" width="48" height="48" style="width:48px;height:48px;border-radius:50%;background-color:#000000;" />' +
                '</td>' +
                '<td valign="middle" style="padding-left:14px;font-family:Inter,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;font-size:18px;font-weight:800;letter-spacing:0.2px;color:#F4F4F5;">Dusk Browser</td>' +
              '</tr></table>' +
            '</td></tr>' +
            '<tr><td style="padding:26px 40px 0 40px;font-family:Inter,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;">' +
              '<div style="font-size:28px;line-height:36px;font-weight:800;color:#FFFFFF;letter-spacing:-0.4px;">Verify your email</div>' +
              '<div style="padding-top:10px;font-size:15px;line-height:24px;color:#A6A6B2;">Enter this code in Dusk to finish adding your account. The code expires in ' + expires + ' minutes.</div>' +
            '</td></tr>' +
            '<tr><td align="center" class="dusk-code" style="padding:30px 24px 6px 24px;">' +
              '<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>' + digitCells + '</tr></table>' +
            '</td></tr>' +
            '<tr><td align="center" style="padding:14px 40px 0 40px;font-family:Inter,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;">' +
              '<div style="font-size:13px;line-height:20px;color:#8b8b99;">One-time code &middot; ' + expires + ' minutes &middot; do not share it</div>' +
            '</td></tr>' +
            '<tr><td style="padding:30px 40px 0 40px;">' +
              '<div style="height:1px;line-height:1px;font-size:0;background-color:#2b2b33;">&nbsp;</div>' +
            '</td></tr>' +
            '<tr><td style="padding:22px 40px 36px 40px;font-family:Inter,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;">' +
              '<div style="font-size:13px;line-height:21px;color:#8b8b99;">If you did not ask for this code, you can ignore this email. Someone may have typed your address by mistake.</div>' +
              '<div style="padding-top:16px;font-size:12px;line-height:18px;color:#63636e;">Dusk Browser &middot; duskbrowser@gmail.com</div>' +
            '</td></tr>' +
          '</table>' +
          '<div style="padding-top:18px;font-family:Inter,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;font-size:11px;line-height:16px;color:#565660;max-width:600px;">You are receiving this email because this address was used to verify an account in Dusk Browser.</div>' +
        '</td></tr>' +
      '</table>' +
    '</body>' +
    '</html>';

  const text =
    'Dusk Browser - verify your email\n\n' +
    'Your Dusk verification code is: ' + safeCode + '\n\n' +
    'Enter this code in Dusk to finish adding your account.\n' +
    'The code expires in ' + expires + ' minutes. Do not share it.\n\n' +
    'If you did not ask for this code, you can ignore this email.\n' +
    'Dusk Browser - duskbrowser@gmail.com\n';

  return { subject: subject, html: html, text: text };
}
