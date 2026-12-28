# VINYL DIG — SHAZAM MUSIC IDENTIFIER

This is a native iOS companion-app blueprint. It is intentionally kept on the
`feature/ios-shazam-app-blueprint` branch and does not change the GitHub Pages Virtual Record Room.

## Product
- App display name: VINYL DIG
- Feature: SHAZAM MUSIC IDENTIFIER
- Recognition: Apple ShazamKit (`SHManagedSession` / `SHSession`)
- UI: dark charcoal, warm gold accents, compact record-store aesthetic
- Result: track title, artist, album artwork when provided by ShazamKit
- Room link: open the existing Virtual Record Room in Safari / in-app web view

## Requirements
- Mac with a current Xcode release for project creation, signing and device builds
- Apple Developer account (user reports registration is complete)
- iPhone running a supported iOS version
- Microphone usage description in Info.plist:
  `NSMicrophoneUsageDescription` = "VINYL DIG uses the microphone briefly to identify music with Shazam."
- Add the ShazamKit capability/framework to the iOS target.
- Ask for microphone permission only after the user taps Identify.
- Stop audio capture immediately after a match, cancellation, or error.
- Do not record or store raw microphone audio.

## Build status
Design and starter source only. No Xcode project, signing, build, TestFlight upload,
or device verification has been performed because a Mac/Xcode environment is not
yet available.

## Next step
When a Mac is available, create an iOS App project in Xcode, add the Swift files
from this folder, configure the microphone usage description and signing team,
then run on a physical iPhone.
