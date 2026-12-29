export interface TeamModel {
  ref: string;
  /** Hosted models use a discriminated response. Existing local adapters may use tagged text. */
  workResponse?: "structured" | undefined;
  complete(
    system: string,
    user: string,
    signal: AbortSignal,
    format?: TeamReplyFormat,
  ): Promise<string>;
}
export interface TeamReplyFormat {
  name: string;
  schema: Record<string, unknown>;
}
