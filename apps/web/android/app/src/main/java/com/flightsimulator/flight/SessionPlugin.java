package com.flightsimulator.flight;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Keeps the player's session token (apps/web/src/platform/androidApp.ts, keystoreTokens): in a file of the app's own,
 * outside backups, encrypted with a key that never leaves the Android Keystore. Never log it, nor put it in an error.
 */
@CapacitorPlugin(name = "Session")
public class SessionPlugin extends Plugin {
    private static final String STORE = "AndroidKeyStore", KEY = "session", CIPHER = "AES/GCM/NoPadding";
    private static final int IV_BYTES = 12, TAG_BITS = 128;

    private AtomicFile file() {
        return new AtomicFile(new File(getContext().getNoBackupFilesDir(), "session"));
    }

    /** The token, or none: never saved, or not readable here any more, which is signed out. */
    @PluginMethod
    public void load(PluginCall call) {
        JSObject kept = new JSObject();
        if (file().getBaseFile().exists()) {
            try {
                byte[] saved = file().readFully();
                KeyStore keys = KeyStore.getInstance(STORE);
                keys.load(null);
                Cipher cipher = Cipher.getInstance(CIPHER);
                cipher.init(Cipher.DECRYPT_MODE, keys.getKey(KEY, null), new GCMParameterSpec(TAG_BITS, saved, 0, IV_BYTES));
                kept.put("token", new String(cipher.doFinal(saved, IV_BYTES, saved.length - IV_BYTES), StandardCharsets.UTF_8));
            } catch (IOException | GeneralSecurityException | RuntimeException e) {
                call.reject("Not read: " + e.getClass().getSimpleName());
                return;
            }
        }
        call.resolve(kept);
    }

    /** With a new key each time, so one that the phone no longer accepts is never in the way. */
    @PluginMethod
    public void save(PluginCall call) {
        String token = call.getString("token");
        if (token == null) {
            call.reject("token is needed");
            return;
        }
        AtomicFile file = file();
        FileOutputStream out = null;
        try {
            KeyGenerator keys = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
            keys.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
            SecretKey key = keys.generateKey();
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.ENCRYPT_MODE, key);
            byte[] secret = cipher.doFinal(token.getBytes(StandardCharsets.UTF_8));
            out = file.startWrite();
            out.write(cipher.getIV());
            out.write(secret);
            file.finishWrite(out);
            call.resolve();
        } catch (IOException | GeneralSecurityException | RuntimeException e) {
            if (out != null) file.failWrite(out);
            call.reject("Not saved: " + e.getClass().getSimpleName());
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        file().delete();
        call.resolve();
    }
}
