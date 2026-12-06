// ─────────────────────────────────────────────────────────────────────────
// LOGIN / ACCOUNT ACCESS EMAIL — sent when a user account is created or
// login credentials need to be shared with the user.
//
// Usage:
//   loginTemplate({ userName, email, password, platformName, logoUrl });
//
// Any field left out falls back to its `{{placeholder}}` — so calling this
// with no data at all returns the raw template (placeholders intact),
// which is exactly what's stored as the "default" EmailTemplate row and
// later filled in via shared/utils/mailer.js `renderTemplate()`.
// ─────────────────────────────────────────────────────────────────────────
const loginTemplate = (data = {}) => {
    const {
        userName = '{{userName}}',
        email = '{{email}}',
        password = '{{password}}',
        platformName = '{{platformName}}',
        logoUrl = '{{logoUrl}}',
        currentYear = new Date().getFullYear(),
    } = data;

    return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="x-apple-disable-message-reformatting" />
<title>Your ${platformName} Login Details</title>
<style>
  @media only screen and (max-width: 600px) {
    .email-container { width: 100% !important; }
    .email-padding { padding-left: 20px !important; padding-right: 20px !important; }
  }
</style>
</head>
<body style="margin:0; padding:0; background-color:#f4f5f7; -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f5f7;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" class="email-container" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px; max-width:600px; background-color:#ffffff; border-radius:12px; overflow:hidden; box-shadow:0 1px 3px rgba(0,0,0,0.08);">

          <!-- Header / Logo -->
          <tr>
            <td align="center" style="background-color:#111827; padding:28px 24px;">
              <!-- {{logoUrl}} — platform logo, filled by the server -->
              <img src="${logoUrl}" alt="${platformName}" width="140" style="display:block; max-width:140px; height:auto; border:0;" />
            </td>
          </tr>

          <!-- Hero -->
          <tr>
            <td class="email-padding" align="center" style="padding:40px 40px 8px 40px;">
              <p style="margin:0 0 8px 0; font-family:Arial, Helvetica, sans-serif; font-size:14px; letter-spacing:1px; color:#6b7280; text-transform:uppercase;">Account ready</p>
              <h1 style="margin:0; font-family:Arial, Helvetica, sans-serif; font-size:24px; line-height:1.3; color:#111827;">Your login access is ready</h1>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td class="email-padding" style="padding:16px 40px 0 40px; font-family:Arial, Helvetica, sans-serif; font-size:15px; line-height:1.6; color:#374151;">
              <!-- {{userName}} — dynamic greeting -->
              <p style="margin:0 0 16px 0;">Hi ${userName},</p>
              <p style="margin:0 0 24px 0;">
                Your account on <strong>${platformName}</strong> has been created and is ready to use.
                Here are your login details:
              </p>
            </td>
          </tr>

          <!-- Credentials box -->
          <tr>
            <td class="email-padding" style="padding:0 40px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f9fafb; border:1px solid #e5e7eb; border-radius:8px;">
                <tr>
                  <td style="padding:20px 24px; font-family:Arial, Helvetica, sans-serif; font-size:14px; color:#374151;">
                    <!-- {{email}} — dynamic registered email -->
                    <p style="margin:0 0 10px 0;"><strong>Email:</strong> ${email}</p>
                    <!-- {{password}} — dynamic password (omit this block from the source template if not applicable) -->
                    <p style="margin:0;"><strong>Password:</strong> ${password}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Security notice -->
          <tr>
            <td class="email-padding" style="padding:24px 40px 8px 40px; font-family:Arial, Helvetica, sans-serif; font-size:13px; line-height:1.6; color:#6b7280;">
              <p style="margin:0;">
                🔒 For your security, please keep these credentials private and avoid sharing them with anyone.
                We recommend changing your password after your first login.
              </p>
            </td>
          </tr>

          <!-- Divider -->
          <tr>
            <td style="padding:24px 40px 0 40px;">
              <hr style="border:none; border-top:1px solid #e5e7eb; margin:0;" />
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td align="center" style="padding:24px 40px 32px 40px; font-family:Arial, Helvetica, sans-serif; font-size:12px; line-height:1.6; color:#9ca3af;">
              <p style="margin:0 0 4px 0;">Didn't request this account? Please contact our support team immediately.</p>
              <!-- {{currentYear}} + {{platformName}} — dynamic footer -->
              <p style="margin:0;">&copy; ${currentYear} ${platformName}. All rights reserved.</p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

export default loginTemplate;
