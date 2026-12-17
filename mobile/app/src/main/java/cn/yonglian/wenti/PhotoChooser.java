package cn.yonglian.wenti;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.provider.MediaStore;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.Toast;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;

/** One user-selected image. Android's camera and document picker own the permissions. */
final class PhotoChooser extends WebChromeClient {
    static final int REQUEST = 91;
    private static final int GRANTS = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private final MainActivity activity;
    private final ArrayList<File> pendingFiles = new ArrayList<>();
    private ValueCallback<Uri[]> callback;
    private Uri output;

    PhotoChooser(MainActivity activity) {
        this.activity = activity;
        File dir = new File(activity.getCacheDir(), CaptureProvider.DIRECTORY);
        File[] stale = dir.listFiles();
        if (stale != null) for (File file : stale) {
            if (file.lastModified() < System.currentTimeMillis() - 3600000L && file.getName().endsWith(".jpg")) {
                file.delete();
            }
        }
    }

    @Override public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> result, FileChooserParams params) {
        if (!activity.activePage() || callback != null) {
            result.onReceiveValue(null);
            return true;
        }
        callback = result;
        boolean camera = params.isCaptureEnabled();
        try {
            Intent intent;
            if (camera) {
                output = CaptureProvider.create(activity);
                pendingFiles.add(CaptureProvider.resolve(activity, output));
                intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                intent.putExtra(MediaStore.EXTRA_OUTPUT, output);
                intent.setClipData(ClipData.newRawUri("image", output));
                intent.addFlags(GRANTS);
            } else {
                intent = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("image/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            activity.startActivityForResult(intent, REQUEST);
        } catch (IOException | RuntimeException e) {
            finish(null);
            toast(camera ? "无法打开相机，请改用相册选择照片" : "无法打开相册，请检查系统图片选择器");
        }
        return true;
    }

    void returned(int code, Intent data) {
        if (callback == null) return;
        Uri image = null;
        if (code == Activity.RESULT_OK && activity.activePage()) {
            try {
                if (output != null && CaptureProvider.resolve(activity, output).length() > 0) {
                    image = output;
                } else if (data != null && data.getData() != null) {
                    Uri picked = data.getData();
                    if ("content".equals(picked.getScheme()) && !CaptureProvider.AUTHORITY.equals(picked.getAuthority())) {
                        String type = activity.getContentResolver().getType(picked);
                        if (type != null && type.startsWith("image/")) image = picked;
                    }
                }
            } catch (RuntimeException ignored) {
                // A broken or revoked external provider should not crash the WebView.
            }
            if (image == null) toast("未能读取照片，请重新选择");
        }
        finish(image);
    }

    private void finish(Uri photo) {
        if (output != null) activity.revokeUriPermission(output, GRANTS);
        output = null;
        ValueCallback<Uri[]> current = callback;
        callback = null;
        if (current != null) current.onReceiveValue(photo == null ? null : new Uri[]{photo});
    }

    private void toast(String text) {
        Toast.makeText(activity, text, Toast.LENGTH_LONG).show();
    }

    void clear() {
        finish(null);
        for (File file : pendingFiles) file.delete();
        pendingFiles.clear();
    }
}
