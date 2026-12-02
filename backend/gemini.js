import { GoogleGenAI } from "@google/genai";
import { ENV } from "./config/env.js";

if (!ENV.GEMINI_API_KEY) throw new Error("Missing GEMINI_API_KEY in backend/.env.");
const ai = new GoogleGenAI({ apiKey: ENV.GEMINI_API_KEY });

const clientMessage = "I want to send an email template to a client about the offer we sent and if they will trigger it. We sat at $150000 while they insisted on $140k."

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

    Create an original, responsive email layout suited to the message. Keep the design professional and readable, and do not copy any third-party branding, wording, logos, links, or assets. Do not invent or borrow logos, SVG marks, links, images, or other brand assets. Use only assets the user provides or explicitly requests.

The font sizings now does not mean all templates generated must have text larger than the default or always be white card with round corners on grey as my reference shows you. You must be creative, use font sizings where necessary as a professional designer will depending on the content of the email.

    Inside the the whole html should contain all the styles it needs for the email. The likely type of templates the user wants is the kind you see large F500 companies like Google, Facebook, Render.com, boundless etc send out, where on browser gmail.com they are centered, clean spaced, etc. We do not want it to looking weird.`,
  });

  console.log(response.text);
}
console.timeEnd("Execution Time");

main();
