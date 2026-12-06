# Searchcraft SMTP

All OTP and notification emails use the existing shared mailer. Select Gmail SMTP
using these server-only environment variables; never commit actual passwords:

```
EMAIL_TRANSPORT=smtp
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=your-sender@gmail.com
SMTP_PASS=your-google-app-password
EMAIL_FROM=your-sender@gmail.com
EMAIL_FROM_NAME=Searchcraft
```

The previous Brevo transport remains the default when EMAIL_TRANSPORT is not smtp.
SMTP success means the receiving SMTP server accepted the message, not inbox delivery.
