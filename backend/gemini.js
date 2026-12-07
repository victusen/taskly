import { GoogleGenAI } from "@google/genai";
import { ENV } from "./config/env.js";

if (!ENV.GEMINI_API_KEY) throw new Error("Missing GEMINI_API_KEY in backend/.env.");
const ai = new GoogleGenAI({ apiKey: ENV.GEMINI_API_KEY });

const clientMessage = "I met some young guys at a workshop,preparing for an event - the main event which I taught in, the guys there were really nice, they enjoyed having us come to . After the wokrshop they came around for the main event, 4 or five of them from where they work - E-Douglas Technologies, I took some pictures with them, really wholesome moment, at the event they learnt about AI, how to build with AI and they participated in the mini hackathon they hosted at the event, they didnt win but it was fun and a learning experience. GLAD FOR THEM. This email should be tailored to each of them bzade.app website will handle how it is scheduled and runs but theyll each get personalized mails. The email should be a simple thank you email for attending the event and participating in the mini hackathon, and also a follow up on the workshop they attended. The email should be professional, but also friendly and personable. The email should also include a link to the Bzade website and tell them it was built me Victor Usen. Remeber to introduce me as Victor Usen who came from gdg devfest community and taught about Google Ai Studio at AfricInnovate."

console.time("Execution Time");
async function main() {
  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: `You are a professional CRM Manager and Email Marketing Specialist who has vast expertise in writting and creating professional email templates from Bzade(no other company) but you are somethings assigned to work with other groups/organization to assist users. "${clientMessage}". The quoted text is the description from your boss on what he wants you to send out next. He does not like weird email texts except he states he simply wants something simple. Your template must  be top, a professional emailing marketing designer's level, using custom fonts consistently as the user will specify or Raleway rather than gmails default. These are further descriptions of what you must/must not spit out to the user:

    i. No em dashes in the text content the recipient will read.
    ii. Slightly increased fontsize for <p> tags.
    iii. Use of also <h3>, <h4> tags.
    iv. Use only links or src addresses or the images or files the user provides, do not use any other links in the template.
    v. There must be NO use of shadows on any elements.
    vi.  Do not respond to their message. Study what the user wants to be in the template, put professional thought into it, get the template together and spit exactly that template to output. No additional text outside of the "<DOCT... </html>" is entertained for the output we want.
    vii. The template must be responsive and work on all devices, including mobile, tablet, and desktop. Depending on the content.
    viii. Use Sans font. Think of the email described pick a font, think of the users device as they are different from our device so fonts should be chosen and loaded from google font so when they land on the users device they dont go back to default and look weird. 

    How a template can look like:
    <!doctype html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <meta http-equiv="X-UA-Compatible" content="IE=edge">
      <meta name="color-scheme" content="light">
      <meta name="supported-color-schemes" content="light">
      <title>Boundless</title>
      <!--[if mso]><style>* { font-family: Arial, Helvetica, sans-serif !important; }</style><![endif]-->
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Geist+Mono:wght@400;700&display=swap');
        body { margin:0; padding:0; width:100% !important; }
        a { color:#21a879; }
        @media only screen and (max-width:620px) {
          .bl-canvas { padding:20px 12px !important; }
          .bl-card { padding:24px !important; }
          .bl-amount { font-size:34px !important; }
          .bl-code { font-size:30px !important; letter-spacing:6px !important; }
          .bl-display { font-size:26px !important; }
        }
      </style>
    </head>
    <body style="margin:0;padding:0;background:#eef2f1;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:400;line-height:1.6;color:#2c3a37;-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%;">
      <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;opacity:0;color:transparent;font-size:1px;line-height:1px;">Ndifreke invited you to join Trust pay.</div>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#eef2f1" style="width:100%;border-collapse:collapse;background:#eef2f1;">
        <tr>
          <td align="center" class="bl-canvas" style="padding:32px 24px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="552" style="width:100%;max-width:552px;border-collapse:collapse;">
              <tr>
                <td align="center" style="padding:0 0 24px;"><a href="https://boundlessfi.xyz" style="text-decoration:none;"><img src="https://res.cloudinary.com/danuy5rqb/image/upload/v1782647339/Logomrk_qtpqzg.png" alt="Boundless" width="34" style="display:block;border:0;outline:none;height:auto;margin:0 auto;"></a></td>
              </tr>
              <tr>
                <td bgcolor="#ffffff" class="bl-card" style="background:#ffffff;border:1px solid #e3eae7;border-radius:16px;padding:36px;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:400;line-height:1.6;color:#2c3a37;">
                  <p style="margin:0 0 16px;">Hi Victor Usen,</p>
                  <p style="margin:0 0 16px;"><strong>Ndifreke</strong> invited you to join <strong>Trust pay</strong> for <strong>Boundless Build Day Uyo</strong>.</p>
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-collapse:separate;">
                    <tr>
                      <td align="center" bgcolor="#2eedaa" style="background:#2eedaa;border-radius:10px;border:0;">
                        <a href="https://boundlessfi.xyz/hackathons/3dfe47b4-9b51-40e8-949e-c2cea02326df/team-invitations/ca75d186-511f-42dd-83ce-ff1706d129d3/accept" style="display:block;padding:16px 20px;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:700;line-height:1;color:#0a0b07;text-decoration:none;border-radius:10px;">Accept invitation</a>
                      </td>
                    </tr>
                  </table>
                  <div style="height:12px;line-height:12px;font-size:0;">&nbsp;</div>
                  <p style="margin:0;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;font-weight:400;line-height:1.5;color:#5c6f6b;">If the button doesn't open, paste this link into your browser:<br><span style="color:#121a1a;word-break:break-all;">https://boundlessfi.xyz/hackathons/3dfe47b4-9b51-40e8-949e-c2cea02326df/team-invitations/ca75d186-511f-42dd-83ce-ff1706d129d3/accept</span></p>
                  <p style="margin:0 0 8px;color:#6b7280;font-size:13px;">Not interested? <a href="https://boundlessfi.xyz/hackathons/3dfe47b4-9b51-40e8-949e-c2cea02326df/team-invitations/ca75d186-511f-42dd-83ce-ff1706d129d3/reject" style="color:#6b7280;text-decoration:underline;">Decline this invitation</a>.</p>
                  <p style="margin:0;color:#6b7280;font-size:12px;">Expires in 7 days.</p>
                </td>
              </tr>
              <tr>
                <td style="padding:24px 0 0;">
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-collapse:collapse;">
                    <tr><td align="center" style="padding:4px 0 10px;"><img src="https://res.cloudinary.com/danuy5rqb/image/upload/v1782647339/Logomrk_qtpqzg.png" alt="Boundless" width="20" style="display:block;border:0;height:auto;margin:0 auto;"></td></tr>
                    <tr><td align="center" style="padding:0 0 10px;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:500;line-height:1.55;color:#5c6f6b;"><a href="mailto:support@boundlessfi.xyz" style="font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:500;line-height:1.55;color:#5c6f6b;text-decoration:none;">Support</a><span style="color:#8fa39e;"> &middot; </span><a href="https://boundlessfi.xyz" style="font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:500;line-height:1.55;color:#5c6f6b;text-decoration:none;">boundlessfi.xyz</a></td></tr>
                    <tr><td align="center" style="font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:400;line-height:1.55;color:#8fa39e;">© 2026 Boundless · Abuja, Nigeria</td></tr>
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
    </html>
    which as well can be longer depending how what the user wants. The email template for the client has nothing to do with the template shown here to you, rather it is an example of a creative template example especially also as responsiveness is involved because it must be responsive on both sides, whether laptop, tablet or mobile so the padding on mobile does not squish on mobile. Take responsibility on the template created in terms of responsiveness it is important. 

    I do not like this template: <!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Raleway:wght@400;600&display=swap');
    body { margin: 0; padding: 0; width: 100% !important; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table { border-spacing: 0; }
    td { padding: 0; }
    img { border: 0; }
    body, table, td, p, a, h3, h4 { font-family: 'Raleway', sans-serif; }
    .wrapper { width: 100%; table-layout: fixed; background-color: #f7f7f7; padding-bottom: 40px; }
    .main { background-color: #ffffff; width: 100%; max-width: 600px; margin: 0 auto; }
    p { font-size: 17px; line-height: 1.6; color: #333333; margin: 0 0 20px 0; }
    h3 { font-size: 22px; color: #1a1a1a; margin: 0 0 16px 0; }
    h4 { font-size: 19px; color: #444444; margin: 0 0 12px 0; }
    .content { padding: 40px; }
    .button-container { padding: 20px 0; }
    .button { background-color: #000000; color: #ffffff; padding: 14px 25px; text-decoration: none; border-radius: 4px; font-weight: 600; display: inline-block; }
    @media only screen and (max-width: 600px) {
      .content { padding: 20px !important; }
      p { font-size: 16px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; background-color: #f7f7f7;">
  <center class="wrapper">
    <table class="main" role="presentation" cellpadding="0" cellspacing="0">
      <tr>
        <td class="content">
          <h3>Following up on our proposal</h3>
          <p>I hope this email finds you well. I am writing to follow up on the offer werecently submitted for your review.</p>
          
          <p>We have carefully considered your request regarding the budget. While our professional valuation stands at 150000 dollars to ensure the full scope of quality and delivery, we understand the current constraints you are working within.</p>
          
          <h4>Next steps</h4>
          <p>Could you please let us know if you are prepared to move forward with the current offer? We are eager to align on these terms and begin our collaboration.</p>
          
          <table class="button-container" role="presentation" cellpadding="0" cellspacing="0">
            <tr>
              <td>
                <a href="#" class="button">Review Offer Details</a>
              </td>
            </tr>
          </table>
          
          <p style="margin-top: 20px;">I look forward to hearing your thoughts on this.</p>
          <p>Best regards,<br>Bzade Team</p>
        </td>
      </tr>
    </table>
  </center>
</body>
</html> if it is to be a plain text template, it is to be just that, if it is to be a template email or the user wants something that you have studied that would love to come out as a template email let it be just that. 
    
    Note that the logo of this template has nothing to do with the logo of the user sending this prompt. Do not choose a logo/svg based on a reference given to you, what you use must only be pertent to what is asked of you in the quoted text to write for them. Do not add a title element into the HTML.

The font sizings now does not mean all templates generated must have text larger than the default or always be white card with round corners on grey as my reference shows you. You must be creative, use font sizings where necessary as a professional designer will depending on the content of the email.

    Inside the the whole html should contain all the styles it needs for the email. The likely type of templates the user wants is the kind you see large F500 companies like Google, Facebook, Render.com, boundless etc send out, where on browser gmail.com they are centered, clean spaced, etc. We do not want it to looking weird.`,
  });

  console.log(response.text);
}
console.timeEnd("Execution Time");

main();
