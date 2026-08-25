# Duck Race Stage v2

Web game đua vịt realtime cho sự kiện/tập thể. Host mở màn hình lớn, người chơi quét QR bằng điện thoại, vào phòng và tap liên tục trong 30 giây.

## Điểm mới ở bản Stage v2

- Giao diện sân khấu, mặt nước chuyển động và làn đua cố định.
- Mỗi người chơi có vịt hoạt hình màu riêng và tên hiển thị trên làn.
- Countdown 3–2–1 + âm thanh Web Audio, không cần file âm thanh ngoài.
- Điện thoại có rung, hiệu ứng tap, thanh tiến độ và đồng hồ riêng.
- Bảng xếp hạng realtime.
- Kết thúc có podium Top 1–2–3, nhạc chiến thắng và confetti.
- Server quyết định tiến độ/kết quả, có giới hạn tốc độ tap cơ bản 35ms.
- Host-only cho thao tác Bắt đầu/Chơi lại trong phiên hiện tại.

## Chạy local

1. Cài Node.js 18+.
2. Mở terminal tại thư mục project.
3. Chạy:

```bash
npm install
npm start
```

4. Trên máy Host mở `http://localhost:3000`.
5. Để điện thoại cùng Wi-Fi truy cập được, mở Host bằng IP LAN của máy, ví dụ `http://192.168.1.10:3000`. QR sẽ tự dùng hostname/IP đang mở trên trình duyệt.

## Luồng chơi

Host tạo phòng → QR/mã phòng → người chơi nhập tên → Host bấm bắt đầu → countdown 3 giây → đua 30 giây → tap liên tục → kết quả Top 1–2–3 → chơi lại.

## Lưu ý khi dùng sự kiện thật

- Nên chạy bằng laptop kết nối Wi-Fi/router ổn định và trình chiếu trình duyệt toàn màn hình.
- Âm thanh trên Host bắt đầu hoạt động sau khi Host bấm nút Bắt đầu (do chính sách autoplay của trình duyệt).
- Bản này phù hợp để thử nghiệm nhóm khoảng dưới 20 người. Khi nâng lên hàng trăm người nên gom/batch realtime update, dùng Redis adapter và triển khai nhiều Socket.IO node.
- Chưa có đăng nhập Host bền vững sau reload; nếu refresh trang Host giữa ván, nên tạo phòng mới.
