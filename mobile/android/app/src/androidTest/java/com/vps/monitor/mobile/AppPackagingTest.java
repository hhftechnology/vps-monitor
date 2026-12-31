package com.vps.monitor.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.content.Intent;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class AppPackagingTest {
    private final Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();

    @Test
    public void launcherMatchesCapacitorConfig() throws Exception {
        JSONObject config = new JSONObject(readAsset("capacitor.config.json"));
        assertEquals("com.vps.monitor.mobile", app.getPackageName());
        assertEquals(app.getPackageName(), config.getString("appId"));
        assertEquals(app.getString(R.string.app_name), config.getString("appName"));
        Intent launch = app.getPackageManager().getLaunchIntentForPackage(app.getPackageName());
        assertNotNull(launch);
        assertEquals(MainActivity.class.getName(), launch.getComponent().getClassName());
    }

    @Test
    public void bundledWebAppAndBackgroundRunnerAreReadable() throws Exception {
        String html = readAsset("public/index.html");
        Matcher module = Pattern.compile("<script[^>]+src=\"(?:\\./)?(assets/[^\"]+\\.js)\"").matcher(html);
        assertTrue("Missing local web bundle", module.find());
        assertNotEmpty("public/" + module.group(1));
        JSONObject config = new JSONObject(readAsset("capacitor.config.json"));
        String runner = config.getJSONObject("plugins").getJSONObject("BackgroundRunner").getString("src");
        assertNotEmpty("public/" + runner);
    }

    private String readAsset(String path) throws IOException {
        try (BufferedReader input = new BufferedReader(
                new InputStreamReader(app.getAssets().open(path), StandardCharsets.UTF_8))) {
            StringBuilder result = new StringBuilder();
            String line;
            while ((line = input.readLine()) != null) result.append(line).append('\n');
            return result.toString();
        }
    }

    private void assertNotEmpty(String path) throws IOException {
        try (java.io.InputStream stream = app.getAssets().open(path)) {
            assertTrue(path, stream.read() != -1);
        }
    }
}
