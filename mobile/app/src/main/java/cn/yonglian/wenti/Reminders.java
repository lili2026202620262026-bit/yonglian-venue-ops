package cn.yonglian.wenti;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** An opt-in session is bound to one LAN origin and the current WebView login. */
final class Reminders {
    private static final String CHANNEL = "work_reminders";
    private static final String ALIAS = "yonglian.reminder.session";
    private static final int ID = 2718;
    private static final AtomicBoolean CHECKING = new AtomicBoolean();

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(CHANNEL, Context.MODE_PRIVATE);
    }

    static boolean allowed(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
            if (channel == null) {
                manager.createNotificationChannel(new NotificationChannel(CHANNEL, "工单与仓库待办",
                        NotificationManager.IMPORTANCE_DEFAULT));
            } else if (channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        }
        return manager.areNotificationsEnabled();
    }

    private static SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    private static String encode(byte[] value) {
        return Base64.encodeToString(value, Base64.NO_WRAP);
    }

    // Encrypt on a worker thread. A host change invalidates the authenticated ciphertext.
    static String seal(String host, String token) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        cipher.updateAAD(host.getBytes(StandardCharsets.UTF_8));
        return encode(cipher.getIV()) + "." + encode(cipher.doFinal(token.getBytes(StandardCharsets.UTF_8)));
    }

    private static String open(String host, String sealed) throws Exception {
        String[] pieces = sealed.split("\\.");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(pieces[0], Base64.NO_WRAP)));
        cipher.updateAAD(host.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(Base64.decode(pieces[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    private static String fingerprint(String token) {
        try {
            return encode(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) { throw new IllegalStateException(e); }
    }

    static boolean enabled(Context c) { return prefs(c).contains("sealed"); }

    static boolean matches(Context c, String host, String token) {
        return host != null && token != null && !token.isEmpty() && host.equals(prefs(c).getString("host", null))
                && fingerprint(token).equals(prefs(c).getString("fingerprint", null));
    }

    static synchronized void enable(Context c, String host, String token, String sealed) {
        stop(c);
        prefs(c).edit().putString("host", host).putString("sealed", sealed)
                .putLong("expires", System.currentTimeMillis() + 86400000L)
                .putString("fingerprint", fingerprint(token)).apply();
        schedule(c);
    }

    static void schedule(Context c) {
        JobScheduler jobs = c.getSystemService(JobScheduler.class);
        if (enabled(c) && jobs.getPendingJob(ID) == null) {
            jobs.schedule(new JobInfo.Builder(ID, new ComponentName(c, ReminderJob.class))
                    .setPeriodic(15 * 60 * 1000L).build());
        }
    }

    static synchronized void stop(Context c) {
        prefs(c).edit().clear().apply();
        c.getSystemService(JobScheduler.class).cancel(ID);
        c.getSystemService(NotificationManager.class).cancel(ID);
    }

    private static synchronized void invalidate(Context c, String sealed) {
        if (sealed.equals(prefs(c).getString("sealed", null))) stop(c);
    }

    /** Background and foreground polls share the same deduplication and logout checks. */
    static void poll(Context c) {
        if (!CHECKING.compareAndSet(false, true)) return;
        try { readAndPublish(c); }
        finally { CHECKING.set(false); }
    }

    private static void readAndPublish(Context c) {
        SharedPreferences p = prefs(c);
        String sealed = p.getString("sealed", null);
        if (sealed == null) return;
        String host = LanServer.parse(p.getString("host", null));
        String token;
        try {
            if (host == null || !allowed(c) || System.currentTimeMillis() >= p.getLong("expires", 0L)) {
                invalidate(c, sealed);
                return;
            }
            token = open(host, sealed);
        } catch (Exception e) {
            invalidate(c, sealed);
            return;
        }
        HttpURLConnection client = null;
        try {
            if (!sealed.equals(p.getString("sealed", null))) return;
            client = (HttpURLConnection) new URL("http://" + host + "/api/reminders").openConnection();
            client.setConnectTimeout(4000);
            client.setReadTimeout(4000);
            client.setInstanceFollowRedirects(false);
            client.setUseCaches(false);
            client.setRequestProperty("Authorization", "Bearer " + token);
            int code = client.getResponseCode();
            if (code == 401 || code == 403) { invalidate(c, sealed); return; }
            if (code != 200) return;
            try (InputStream in = client.getInputStream()) {
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                byte[] chunk = new byte[4096];
                int count;
                while ((count = in.read(chunk)) != -1) {
                    if (Thread.currentThread().isInterrupted() || buffer.size() + count > 1048576) return;
                    buffer.write(chunk, 0, count);
                }
                publish(c, sealed, new JSONObject(buffer.toString("UTF-8")).getJSONArray("reminders"));
            }
        } catch (Exception ignored) {
            // A laptop can go offline. Wait for the next poll without losing the session.
        } finally {
            if (client != null) client.disconnect();
        }
    }

    @SuppressWarnings("deprecation") // API 24–25 do not have notification channels.
    private static synchronized void publish(Context c, String sealed, JSONArray rows) throws Exception {
        SharedPreferences p = prefs(c);
        if (!sealed.equals(p.getString("sealed", null)) || Thread.currentThread().isInterrupted()) return;
        Set<String> seen = p.getStringSet("seen", Collections.emptySet());
        Set<String> keys = new HashSet<>();
        JSONObject latest = null;
        int fresh = 0;
        for (int i = 0; i < rows.length(); ++i) {
            JSONObject row = rows.getJSONObject(i);
            // A pending task can also become overdue later on the same day.
            String key = row.getString("key") + ":" + row.optString("level");
            if (!keys.add(key) || seen.contains(key)) continue;
            fresh++;
            if (latest == null || (!"urgent".equals(latest.optString("level")) &&
                    "urgent".equals(row.optString("level")))) latest = row;
        }
        if (keys.equals(seen)) return;
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        if (latest == null) {
            manager.cancel(ID);
        } else {
            Intent show = new Intent(c, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent action = PendingIntent.getActivity(c, ID, show,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            String title = latest.optString("title", "工作提醒");
            if (fresh > 1) title = fresh + " 条新待办 · " + title;
            String text = latest.optString("body", "点按返回工作台");
            Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                    ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
            manager.notify(ID, builder.setSmallIcon(R.drawable.notify).setColor(c.getColor(R.color.primary))
                    .setCategory(Notification.CATEGORY_REMINDER).setVisibility(Notification.VISIBILITY_PRIVATE)
                    .setContentTitle(title).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text))
                    .setContentIntent(action).setAutoCancel(true).build());
        }
        p.edit().putStringSet("seen", keys).apply();
    }
}
