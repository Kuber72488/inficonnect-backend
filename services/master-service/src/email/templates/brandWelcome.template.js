// ─────────────────────────────────────────────────────────────────────────
// BRAND ONBOARDING / WELCOME EMAIL — sent when a new brand is successfully
// onboarded onto the platform.
//
// Usage:
//   brandWelcomeTemplate({ brandName, userName, platformName, dashboardUrl, logoUrl });
//
// Any field left out falls back to its `{{placeholder}}` — so calling this
// with no data at all returns the raw template (placeholders intact),
// which is exactly what's stored as the "default" EmailTemplate row and
// later filled in via shared/utils/mailer.js `renderTemplate()`.
// ─────────────────────────────────────────────────────────────────────────
const brandWelcomeTemplate = (data = {}) => {
    const {
        brandName = '{{brandName}}',
        userName = '{{userName}}',
        platformName = '{{platformName}}',
        dashboardUrl = '{{dashboardUrl}}',
        logoUrl = '{{logoUrl}}',
        currentYear = new Date().getFullYear(),
    } = data;

    return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="x-apple-disable-message-reformatting" />
<title>Welcome to ${platformName}</title>
<style>
  @media only screen and (max-width: 600px) {
    .email-container { width: 100% !important; }
    .email-padding { padding-left: 20px !important; padding-right: 20px !important; }
    .email-button { width: 100% !important; text-align: center !important; }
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
              <!-- {{logoUrl}} — brand or platform logo placeholder -->
              <img src="${logoUrl}" alt="${platformName}" width="140" style="display:block; max-width:140px; height:auto; border:0;" />
            </td>
          </tr>

          <!-- Hero -->
          <tr>
            <td class="email-padding" align="center" style="padding:40px 40px 8px 40px;">
              <p style="margin:0 0 8px 0; font-family:Arial, Helvetica, sans-serif; font-size:14px; letter-spacing:1px; color:#6b7280; text-transform:uppercase;">Welcome aboard</p>
              <!-- {{brandName}} — dynamic brand name -->
              <h1 style="margin:0; font-family:Arial, Helvetica, sans-serif; font-size:26px; line-height:1.3; color:#111827;">Welcome to ${platformName}, ${brandName}! 🎉</h1>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td class="email-padding" style="padding:16px 40px 0 40px; font-family:Arial, Helvetica, sans-serif; font-size:15px; line-height:1.6; color:#374151;">
              <!-- {{userName}} — dynamic greeting -->
              <p style="margin:0 0 16px 0;">Hi ${userName},</p>
              <p style="margin:0 0 16px 0;">
                Great news — <strong>${brandName}</strong> has been successfully onboarded onto ${platformName}.
                Your account is ready to go.
              </p>
              <p style="margin:0 0 24px 0;">
                You can now log in to your dashboard to manage your store, catalogues, products,
                and every other part of your brand's operations — all in one place.
              </p>
            </td>
          </tr>

          <!-- CTA Button -->
          <tr>
            <td align="center" style="padding:8px 40px 40px 40px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" class="email-button" style="border-radius:8px; background-color:#4f46e5;">
                    <!-- {{dashboardUrl}} — configurable login/dashboard URL -->
                    <a href="${dashboardUrl}" target="_blank"
                       style="display:inline-block; padding:14px 32px; font-family:Arial, Helvetica, sans-serif; font-size:15px; font-weight:bold; color:#ffffff; text-decoration:none; border-radius:8px;">
                      Login to Dashboard
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Divider -->
          <tr>
            <td style="padding:0 40px;">
              <hr style="border:none; border-top:1px solid #e5e7eb; margin:0;" />
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td align="center" style="padding:24px 40px 32px 40px; font-family:Arial, Helvetica, sans-serif; font-size:12px; line-height:1.6; color:#9ca3af;">
              <p style="margin:0 0 4px 0;">Need help? Just reply to this email — we're happy to assist.</p>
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

export default brandWelcomeTemplate;
