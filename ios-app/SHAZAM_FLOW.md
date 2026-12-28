# Recognition flow

1. User taps **TAP TO IDENTIFY**.
2. Request microphone permission.
3. Start ShazamKit recognition session.
4. Display the matched media title, artist and artwork metadata returned by ShazamKit.
5. Stop capture and return to the idle state.
6. Offer a button to open the VIRTUAL RECORD ROOM.

## Privacy
- No continuous listening.
- No background microphone access.
- No audio upload or retention by VINYL DIG.
- Show a clear listening state while recognition is active.
- Provide a Stop button and handle permission denial gracefully.
