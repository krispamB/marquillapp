import { IsDefined, ValidateBy } from 'class-validator';
import { pastedLink, pastedPublishedAt } from '../pasted-post';
import { IsPastedText, Omittable, Trim } from './series-text.decorators';

export class PasteMemoryEntryDto {
  /** The post as published: trimmed, then 1 to 3,000 characters. */
  @IsPastedText()
  text: string;

  /** `YYYY-MM-DD`, not in the future anywhere on Earth. */
  @IsDefined()
  @ValidateBy({
    name: 'isPastedPublishedOn',
    validator: {
      validate: (value: unknown) => pastedPublishedAt(value) !== undefined,
      defaultMessage: () =>
        'publishedOn must be a real date as YYYY-MM-DD, and not in the future',
    },
  })
  publishedOn: string;

  /** An `https` address on linkedin.com. Empty means none; `null` is refused. */
  @Omittable()
  @Trim()
  @ValidateBy({
    name: 'isLinkedInLink',
    validator: {
      validate: (value: unknown) =>
        value === '' || pastedLink(value) !== undefined,
      defaultMessage: () => 'link must be an https address on linkedin.com',
    },
  })
  link?: string;
}
