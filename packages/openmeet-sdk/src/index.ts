/**
 * OpenMeet Embed SDK
 *
 * Embed OpenMeet video conferences in any website
 *
 * @example
 * ```typescript
 * import { OpenMeet } from 'openmeet-sdk';
 *
 * const meet = new OpenMeet({
 *   container: '#meeting',
 *   baseUrl: 'https://meet.example.com'
 * });
 *
 * await meet.join('room-123', {
 *   token: 'your-jwt-token',
 *   username: 'John Doe'
 * });
 *
 * meet.on('participant-joined', (p) => {
 *   console.log(`${p.name} joined the meeting`);
 * });
 * ```
 *
 * @packageDocumentation
 */

export { OpenMeet, default } from "./openmeet";

export type {
  OpenMeetOptions,
  JoinOptions,
  EmbedParticipant,
  EmbedState,
  ChatMessage,
  LayoutMode,
  EventMap,
  EventName,
  EventCallback,
} from "./types";
