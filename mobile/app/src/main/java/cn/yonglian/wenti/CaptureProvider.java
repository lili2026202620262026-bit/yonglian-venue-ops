package cn.yonglian.wenti;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.UUID;

/** Camera gets a temporary grant for exactly one newly-created file. */
public final class CaptureProvider extends ContentProvider {
    static final String AUTHORITY = "cn.yonglian.wenti.camera";
    static final String DIRECTORY = "camera";

    static Uri create(Context context) throws IOException {
        File dir = new File(context.getCacheDir(), DIRECTORY);
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("cache");
        String name = UUID.randomUUID() + ".jpg";
        if (!new File(dir, name).createNewFile()) throw new IOException("image");
        return Uri.parse("content://" + AUTHORITY + "/" + name);
    }

    static File resolve(Context context, Uri uri) {
        String name = uri.getLastPathSegment();
        if (!AUTHORITY.equals(uri.getAuthority()) || uri.getPathSegments().size() != 1 ||
                name == null || !name.matches("[a-f0-9-]{36}\\.jpg")) {
            throw new IllegalArgumentException("Invalid capture URI");
        }
        return new File(new File(context.getCacheDir(), DIRECTORY), name);
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return "image/jpeg"; }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File file = resolve(getContext(), uri);
        if (!file.isFile()) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode));
    }

    @Override public Cursor query(Uri uri, String[] projection, String filter, String[] args, String order) {
        File file = resolve(getContext(), uri);
        if (projection == null) projection = new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor result = new MatrixCursor(projection, 1);
        MatrixCursor.RowBuilder row = result.newRow();
        for (String col : projection) {
            if (OpenableColumns.DISPLAY_NAME.equals(col)) row.add(file.getName());
            else if (OpenableColumns.SIZE.equals(col)) row.add(file.length());
            else row.add(null);
        }
        return result;
    }

    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String where, String[] args) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String where, String[] args) { return 0; }
}
