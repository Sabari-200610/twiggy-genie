export interface StructuredErrorBody {
  code: string;
  message: string;
  suggestion: string;
}

export class DomainError extends Error {
  public readonly code: string;
  public readonly suggestion: string;
  public readonly statusCode: number;

  constructor(
    code: string,
    message: string,
    suggestion: string,
    statusCode = 400
  ) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.suggestion = suggestion;
    this.statusCode = statusCode;
  }

  toJSON(): StructuredErrorBody {
    return {
      code: this.code,
      message: this.message,
      suggestion: this.suggestion,
    };
  }
}
