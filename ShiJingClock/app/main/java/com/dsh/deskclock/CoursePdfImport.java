package com.dsh.deskclock;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.IOException;
import org.json.JSONArray;

final class CoursePdfImport {
    private static final int MAX_PAGES = 6;
    private static final int MAX_BYTES = 25 * 1024 * 1024;

    static JSONArray read(Context context, Uri uri) throws Exception {
        File local = File.createTempFile("timetable-", ".pdf", context.getCacheDir());
        JSONArray pages = new JSONArray();
        try {
            try (InputStream input = context.getContentResolver().openInputStream(uri);
                 FileOutputStream output = new FileOutputStream(local)) {
                if (input == null) { throw new IOException("PDF unavailable"); }
                byte[] buffer = new byte[32768];
                int count;
                int size = 0;
                while ((count = input.read(buffer)) != -1) {
                    size += count;
                    if (size > MAX_BYTES) { throw new ScheduleAi.UserError("PDF 文件不能超过 25 MB"); }
                    output.write(buffer, 0, count);
                }
            }
            try (PdfRenderer renderer = open(local)) {
                int count = renderer.getPageCount();
                if (count < 1 || count > MAX_PAGES) {
                    throw new ScheduleAi.UserError("请导入 1–6 页的课表 PDF");
                }
                for (int index = 0; index < count; index++) {
                    try (PdfRenderer.Page page = renderer.openPage(index)) {
                        pages.put(render(page));
                    }
                }
            }
        } finally {
            local.delete();
        }
        return ScheduleAi.readTimetable(context, pages);
    }

    private static PdfRenderer open(File file) throws IOException {
        ParcelFileDescriptor descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
        try {
            return new PdfRenderer(descriptor);
        } catch (RuntimeException | IOException failure) {
            descriptor.close();
            throw failure;
        }
    }

    private static String render(PdfRenderer.Page page) throws Exception {
        int width = page.getWidth(), height = page.getHeight();
        if (width < 1 || height < 1) { throw new IOException("Invalid page size"); }
        float ratio = 2000f / Math.max(width, height);
        Bitmap bitmap = Bitmap.createBitmap(Math.max(1, Math.round(width * ratio)),
                Math.max(1, Math.round(height * ratio)), Bitmap.Config.ARGB_8888);
        try {
            bitmap.eraseColor(Color.WHITE);
            Matrix transform = new Matrix();
            transform.setScale(ratio, ratio);
            page.render(bitmap, null, transform, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            ByteArrayOutputStream image = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.JPEG, 82, image);
            if (image.size() > 850000) {
                image.reset();
                bitmap.compress(Bitmap.CompressFormat.JPEG, 60, image);
            }
            if (image.size() > 850000 || image.size() == 0) {
                throw new ScheduleAi.UserError("PDF 页面过于复杂，请压缩后重试");
            }
            return "data:image/jpeg;base64," + Base64.encodeToString(image.toByteArray(), Base64.NO_WRAP);
        } finally {
            bitmap.recycle();
        }
    }
}
