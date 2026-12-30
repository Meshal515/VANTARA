package com.vantara.anime.player

import android.content.Context
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultDataSource
import com.vantara.addons.torrent.TorrentEngine
import com.vantara.anime.stream.Candidate
import okhttp3.OkHttpClient

/** ناقل فيديو المرشح: واحد للمشغّل ولـ«اللحظة» ([MomentPlayer])، فالسياسة والكاش والتورنت لا تختلف بينهما. */
@OptIn(UnstableApi::class)
internal object MediaTransport {
    /** عميل فيديو هذا المرشح وترجمته: سياسة الإضافات لمصادرها، وجلسة تحقق المصدر نفسه لموقعه. */
    fun client(c: Candidate, base: OkHttpClient): OkHttpClient = if (c.sourceId.startsWith("addon|"))
        com.vantara.addons.nativeAddonMediaClient(base, c.url, c.headers,
            plainMedia = c.sourceId.startsWith(com.vantara.anime.AnimeEngine.RUNTIME_SOURCE_PREFIX), sourceId = c.sourceId) else base

    fun factory(context: Context, c: Candidate, base: OkHttpClient, preview: Boolean = false): DataSource.Factory {
        val delegate = DefaultDataSource.Factory(context, MediaCache.factory(context, client(c, base), c.headers))
        return when {
            !c.url.startsWith("vantara-torrent:") -> delegate
            preview -> TorrentEngine.get(context).previewDataSourceFactory(delegate)
            else -> TorrentEngine.get(context).dataSourceFactory(delegate)
        }
    }
}
