import Mustache from 'mustache';

export function renderTemplate(template: string, data: unknown): string {
  return Mustache.render(template, data);
}
