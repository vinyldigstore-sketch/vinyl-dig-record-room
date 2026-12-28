import SwiftUI

struct ContentView: View {
    @StateObject private var recognizer = ShazamRecognizer()
    private let roomURL = URL(string: "https://vinyldigstore-sketch.github.io/vinyl-dig-record-room/")!

    var body: some View {
        ZStack {
            Color(red: 0.055, green: 0.05, blue: 0.045).ignoresSafeArea()
            VStack(spacing: 26) {
                Text("VINYL DIG")
                    .font(.system(size: 15, weight: .semibold, design: .rounded))
                    .tracking(5)
                    .foregroundStyle(Color(red: 0.82, green: 0.67, blue: 0.46))

                Text("SHAZAM MUSIC IDENTIFIER")
                    .font(.system(size: 12, weight: .medium))
                    .tracking(2)
                    .foregroundStyle(.white.opacity(0.75))

                Button {
                    if recognizer.isListening { recognizer.stop() }
                    else { Task { await recognizer.identify() } }
                } label: {
                    VStack(spacing: 14) {
                        Image(systemName: recognizer.isListening ? "waveform" : "waveform.circle.fill")
                            .font(.system(size: 54))
                        Text(recognizer.isListening ? "LISTENING…  TAP TO STOP" : "TAP TO IDENTIFY")
                            .font(.system(size: 13, weight: .semibold))
                            .tracking(1.5)
                    }
                    .foregroundStyle(Color(red: 0.91, green: 0.78, blue: 0.59))
                    .frame(maxWidth: .infinity, minHeight: 190)
                    .background(Color.white.opacity(0.045), in: RoundedRectangle(cornerRadius: 22))
                    .overlay(RoundedRectangle(cornerRadius: 22).stroke(.white.opacity(0.13)))
                }
                .buttonStyle(.plain)

                if let result = recognizer.match {
                    VStack(spacing: 7) {
                        Text(result.title).font(.title2.bold()).foregroundStyle(.white)
                        Text(result.artist).foregroundStyle(.white.opacity(0.72))
                        if let album = result.album {
                            Text(album).font(.caption).foregroundStyle(.white.opacity(0.55))
                        }
                    }
                    .multilineTextAlignment(.center)
                }

                if let message = recognizer.errorMessage {
                    Text(message).font(.footnote).foregroundStyle(.orange).multilineTextAlignment(.center)
                }

                Spacer()

                Link(destination: roomURL) {
                    Label("OPEN VIRTUAL RECORD ROOM", systemImage: "arrow.up.right.square")
                        .font(.system(size: 11, weight: .semibold))
                        .tracking(1)
                        .foregroundStyle(Color(red: 0.82, green: 0.67, blue: 0.46))
                }
            }
            .padding(26)
        }
        .preferredColorScheme(.dark)
    }
}
