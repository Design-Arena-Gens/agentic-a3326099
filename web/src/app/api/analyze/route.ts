import { NextResponse } from "next/server";
import OpenAI from "openai";
import type {
  ResponseInputImage,
  ResponseInputMessageContentList,
  ResponseInputText,
  ResponseOutputItem,
  ResponseOutputMessage,
  ResponseOutputText,
} from "openai/resources/responses/responses";

const MODEL = process.env.IMAGE_ANALYSIS_MODEL ?? "gpt-4o-mini";
const BASE_PROMPT =
  process.env.IMAGE_ANALYSIS_PROMPT ??
  [
    "Du är en professionell bildanalytiker som arbetar på svenska.",
    "Analysera bilderna noggrant och identifiera viktiga observationer, potentiella risker, avvikelser och rekommenderade åtgärder.",
    "Var tydlig och strukturerad i din återkoppling och använd punktlistor där det hjälper läsaren.",
  ].join(" ");

const MAX_FILES = 6;
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const runtime = "nodejs";
export const maxDuration = 60;

const isMessageItem = (item: ResponseOutputItem): item is ResponseOutputMessage =>
  (item as ResponseOutputMessage).type === "message";

const collectTextFromOutput = (output: ResponseOutputItem[] | undefined): string[] => {
  if (!output || output.length === 0) {
    return [];
  }

  return output.flatMap((item) => {
    if (isMessageItem(item)) {
      return item.content
        ?.filter((content): content is ResponseOutputText => content.type === "output_text")
        .map((content) => content.text) ?? [];
    }

    return [];
  });
};

export async function POST(request: Request) {
  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json(
      { error: "OPENAI_API_KEY saknas i serverns miljövariabler." },
      { status: 500 },
    );
  }

  const formData = await request.formData();
  const files = formData.getAll("images").filter((value): value is File => value instanceof File);
  const notes = (formData.get("notes") as string | null)?.trim() ?? "";

  if (files.length === 0) {
    return NextResponse.json({ error: "Inga bilder mottogs." }, { status: 400 });
  }

  if (files.length > MAX_FILES) {
    return NextResponse.json(
      { error: `Maximalt ${MAX_FILES} bilder kan analyseras åt gången.` },
      { status: 400 },
    );
  }

  for (const file of files) {
    if (!file.type.startsWith("image/")) {
      return NextResponse.json({ error: "Endast bildformat stöds." }, { status: 400 });
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: `Varje bild måste vara mindre än ${Math.round(MAX_FILE_SIZE_BYTES / (1024 * 1024))} MB.` },
        { status: 400 },
      );
    }
  }

  try {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const imageContent = await Promise.all(
      files.map(async (file): Promise<ResponseInputImage> => {
        const arrayBuffer = await file.arrayBuffer();
        const base64 = Buffer.from(arrayBuffer).toString("base64");
        const mimeType = file.type || "image/jpeg";

        return {
          type: "input_image",
          image_url: `data:${mimeType};base64,${base64}`,
          detail: "high",
        };
      }),
    );

    const userContent: ResponseInputMessageContentList = [
      ...(notes.length > 0
        ? [
            {
              type: "input_text",
              text: `Användarens tilläggsinstruktioner: ${notes}`,
            } satisfies ResponseInputText,
          ]
        : []),
      ...imageContent,
    ];

    const systemContent: ResponseInputMessageContentList = [
      {
        type: "input_text",
        text: BASE_PROMPT,
      },
    ];

    const response = await client.responses.create({
      model: MODEL,
      input: [
        {
          role: "system",
          content: systemContent,
        },
        {
          role: "user",
          content: userContent,
        },
      ],
      max_output_tokens: 700,
    });

    const aggregatedText =
      typeof response.output_text === "string" && response.output_text.trim().length > 0
        ? response.output_text
        : collectTextFromOutput(response.output).join("\n\n");

    const resultText =
      aggregatedText && aggregatedText.trim().length > 0 ? aggregatedText.trim() : "Inget svar genererades.";

    return NextResponse.json({ result: resultText });
  } catch (error) {
    console.error("Image analysis failed:", error);
    return NextResponse.json(
      { error: "Ett fel uppstod vid analysen. Försök igen senare." },
      { status: 500 },
    );
  }
}
