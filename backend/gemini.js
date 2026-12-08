import { GoogleGenAI } from "@google/genai";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ENV } from "./config/env.js";

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""').replace(/[\r\n]+/g, " ")}"`;
}

export function buildEmailTemplateContextCsv(context = {}) {
  if (context == null) context = {};
  const rows = [];
  for (const path of context.selectedAssetPaths || []) {
    rows.push(["image_path", "img_src", path]);
  }
  for (const name of context.dataVariables || []) {
    rows.push(["data_variable", "token", `{${name}}`]);
  }
  return rows.length
    ? [["category", "name", "value"], ...rows].map((row) => row.map(csvCell).join(",")).join("\n")
    : "";
}

export async function generateEmailTemplateContent(
  clientMessage,
  templateContext = {},
  aiClient,
) {
  if (typeof clientMessage !== "string" || !clientMessage.trim()) {
    throw new Error("An email description is required.");
  }
  if (!ENV.GEMINI_API_KEY && !aiClient) {
    throw new Error("Missing GEMINI_API_KEY in backend/.env.");
  }
  const ai = aiClient || new GoogleGenAI({ apiKey: ENV.GEMINI_API_KEY });
  const contextCsv = buildEmailTemplateContextCsv(templateContext);
  const contextPrompt = contextCsv
    ? `\n\nThe following CSV contains only the user's selected image paths and available data variables. Use the exact image paths as image src values and the exact variable tokens when relevant. Do not invent additional image URLs or data variables.\n${contextCsv}`
    : "";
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
    ix. Space words properly, do not squish words together, use proper spacing and padding for the template to look professional and clean.
    x. Do not act on your own accord if the user specifically has not added their photo or logos to use or provided links to use, do not add any logos or images or links that are not provided by the user. Do not use any other links in the template.
    xi. Read the spreadsheet variables, also the one  provided by the user and use the variables in the template to personalize the email for each recipient.
    xii. If the user has selected an image(s), use them in the template, do not use any other images or logos or links that are not provided by the user.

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
    which as well can be longer depending how what the user wants in it. This email is an example of a creative template example as professional responsiveness is involved because the template must be perfectly responsive, well spaced, properly padded and paddings properly adjusted across screen sizes: tablet, mobile, pc templated gmail.com screensize so a rigid padding dont squash how the template looks on mobile.

    Here is another template e.g for context of the styling, it features simplicity, plainness, clarity, ease, directness, and naturalness spacing or words alike, use of clear color, font decision use, responsive font sizing, look at this template not as the exact reference to use but as another 1/1000000 creative email templates examples you can come up with that has what the user has described in mind.

    Note that the logo of this templates have nothing to do with the logo of the user sending this prompt. Do not choose a logo/svg based on a reference given to you, what you use must only be pertent to what is asked of you in the quoted text to write for them. Do not add a title element into the HTML.

The font sizings here don't mean all templates generated must have text same size as the gmail default or always be white card with round corners on grey as the reference shown. You must be creative, use fonts as a professional designer depending on the context of the email.

    Inside the the whole html should contain all the styles it needs for the email. The likely type of templates the user wants are the kinds F500 companies: Google, Facebook, Render.com, boundless etc send out, where on browser gmail.com they are centered, clean spaced, etc. I don't want it weird generic.

    ${contextPrompt}`,
  });

  return response.text || "";
}

async function main() {
  const clientMessage = process.argv.slice(2).join(" ").trim();
  if (!clientMessage) {
    throw new Error(
      'Provide the client message as an argument, e.g. node gemini.js "Write a welcome email."',
    );
  }

  console.time("Gemini template generation");
  try {
    console.log(await generateEmailTemplateContent(clientMessage));
  } finally {
    console.timeEnd("Gemini template generation");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
