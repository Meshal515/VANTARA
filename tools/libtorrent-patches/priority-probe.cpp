// برهان 0005 على منتقي القطع في libtorrent نفسه (بلا شبكة ولا قرص): قطعة نجحت بصمتها وآخر كتلها لم تُكتب بعد، ثم صارت
// «لا تُنزَّل» لأن القارئ تجاوزها. قبل 0005 تُعد مرتين (عندنا ومستبعدة)، فيعلن المنتقي أن كل المطلوب اكتمل وقطعة ناقصة
// ما زالت مطلوبة: التورنت «منتهٍ» والمشغّل ينتظر بلا نهاية (Windows Debug: القطعة 6 لمدة 120 ث، state=4).
//
// البناء (مكتبة ثابتة؛ الرموز الداخلية لا تُصدَّر من المشتركة):
//   g++ -std=c++17 $(pkg-config --cflags libtorrent-rasterbar) priority-probe.cpp -o priority-probe $(pkg-config --libs --static libtorrent-rasterbar)
#include <cstdio>
#include "libtorrent/piece_picker.hpp"
#include "libtorrent/torrent_peer.hpp"

namespace lt = libtorrent;

int main() {
    int constexpr blocks = 4, pieces = 8;
    int constexpr block = 0x4000;
    int failures = 0;
    auto const check = [&](bool ok, char const* what) { std::printf("%s %s\n", ok ? "ok  " : "FAIL", what); failures += ok ? 0 : 1; };

    lt::piece_picker p(std::int64_t(pieces) * blocks * block, blocks * block);
    auto const left = [&] { return p.want().num_pieces - p.have_want().num_pieces; };
    lt::ipv4_peer peer(lt::tcp::endpoint(lt::make_address_v4("10.0.0.1"), 6881), true, {});
    lt::piece_index_t const read(0), next(1);

    // القارئ على القطعة 0، والتالية 1، وما بعدهما مستبعد (وضع التركيز)
    for (int i = 2; i < pieces; ++i) p.set_piece_priority(lt::piece_index_t(i), lt::dont_download);

    // كل كتل القطعة 0 وصلت وفي طابور الكتابة، ونجحت بصمتها قبل أن تكتمل الكتابة
    for (int b = 0; b < blocks; ++b) p.mark_as_downloading({read, b}, &peer);
    for (int b = 0; b < blocks; ++b) p.mark_as_writing({read, b}, &peer);
    p.piece_passed(read);
    check(!p.is_piece_flushed(read) && p.have_piece(read), "the piece passed its hash and is not flushed yet");
    check(!p.is_finished(), "piece 1 is still missing");

    // القارئ انتقل إلى القطعة 1
    p.set_piece_priority(read, lt::dont_download);
    check(!p.is_finished(), "moving past a verified but unflushed piece does not finish the torrent");
    check(left() == 1, "exactly piece 1 is left");

    for (int b = 0; b < blocks; ++b) p.mark_as_finished({read, b}, &peer);
    check(p.is_piece_flushed(read), "the piece reached the disk");
    check(!p.is_finished(), "still not finished after the flush");

    // رجوع للخلف: القطعة المكتوبة تعود مطلوبة، ثم تصل الأخيرة
    p.set_piece_priority(read, lt::default_priority);
    check(!p.is_finished() && left() == 1, "seeking back keeps the count exact");
    p.piece_flushed(next);
    check(p.is_finished() && left() == 0, "finished only when the last wanted piece arrives");
    return failures;
}
