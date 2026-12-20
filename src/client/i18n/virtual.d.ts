declare module "virtual:messages" {
  import type { MessageFormatElement } from "@formatjs/icu-messageformat-parser";
  const messages: Record<"uk" | "en", Record<string, MessageFormatElement[]>>;
  export default messages;
}
