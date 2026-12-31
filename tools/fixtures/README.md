VANTARA authored decoder fixture

vantara-4k-hevc10.mp4 is an original3-second3840×2160,12fps,HEVC10-bit color/grid fixture generated with FFmpeg lavfi. It contains no third-party footage or audio. The native Windows runtime check verifies actual decoded dimensions and subtitle timing; it does not benchmark complex4K films or torrent throughput.

languages.mkv is an original 40-second 320x180 clip made with FFmpeg lavfi: test pattern, three sine-wave audio tracks tagged rus (default), jpn and eng, and three subtitle tracks tagged rus (default), eng and ara. It proves which track the player picks from the order set in Settings (tools/apk-journeys/tune-stage.mjs).
