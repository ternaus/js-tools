export interface Finding {
  file: string;
  line?: number;
  rule: string;
  message: string;
}
