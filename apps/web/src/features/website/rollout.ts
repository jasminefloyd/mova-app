import { rebookingAutopilotEnabled, seatFillerEnabled, textsEnabled } from '../../lib/env';

export const publicAutomation = {
  seatFiller: seatFillerEnabled && textsEnabled,
  rebooking: rebookingAutopilotEnabled && textsEnabled,
};
