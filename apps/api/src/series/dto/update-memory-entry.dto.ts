import {
  IsHowItWasTold,
  IsWhatItSaid,
  Omittable,
} from './series-text.decorators';

export class UpdateMemoryEntryDto {
  /** Required in the result: omit it only when the entry already has it. */
  @Omittable()
  @IsWhatItSaid()
  whatItSaid?: string;

  /** An empty value clears it. */
  @Omittable()
  @IsHowItWasTold()
  howItWasTold?: string;
}
