# 다이어리

쓴 사람만 읽을 수 있는 웹 다이어리입니다. 일기는 이용자 기기에서 잠근 뒤 저장하므로 운영자도 읽을 수 없습니다. 자세한 방식은 [docs/design.md](docs/design.md)에 있습니다.

## 처음 한 번만 하는 설정

1. **Supabase 프로젝트 만들기:** [supabase.com](https://supabase.com)에서 지역을 서울(Northeast Asia, Seoul)로 고릅니다.
2. **저장소 만들기:** SQL Editor에 `supabase/schema.sql` 전체를 붙여넣고 실행합니다.
3. **사이트에 연결하기:** `index.html` 위쪽에 있는 Supabase 주소 두 곳과 publishable key를 바꿉니다. 같은 파일의 `demo.js`를 `vendor/supabase.js`로 바꾸고 `demo.js` 파일은 지웁니다. 그전까지는 글이 저장되지 않는 체험판입니다. secret key와 service_role key는 절대 넣지 않습니다.
4. **주소 등록:** Authentication > URL Configuration의 Site URL과 Redirect URLs에 사이트 주소를 넣습니다.
5. **메일 설정:** Authentication의 SMTP 설정에 메일 발송 서비스를 연결합니다. **연결하지 않으면 팀원 말고는 가입 확인 메일을 받지 못합니다.** 연결한 뒤 Rate Limits에서 시간당 메일 수도 올립니다.
6. **공개하기:** GitHub의 Settings > Pages에서 `main` 브랜치의 `/ (root)`를 고릅니다.
7. **개인정보처리방침:** `privacy.html`의 노란 부분을 채웁니다.
8. **마지막 확인:** 실제 주소에서 가입, 쓰기, 비밀번호 바꾸기, 탈퇴를 한 번씩 해봅니다.

## 둘이 함께 고치기

1. GitHub의 Settings > Collaborators에서 상대방을 초대합니다.
2. Settings > Rules에서 `main` 브랜치에 규칙을 만듭니다. "Require a pull request before merging"의 승인 수는 1, "Require status checks"는 `test`, 예외(bypass)는 없음으로 둡니다. **한 사람이 혼자 코드를 바꿔 앞으로 쓰는 일기를 빼내기 어렵게 하는 장치이므로 꼭 켜세요.** 저장소 주인은 이 규칙을 끌 수 있으니, 규칙이 켜져 있는지 서로 확인하세요.
3. 고칠 때는 각자 새 브랜치에서 작업하고 Pull request를 올립니다. Claude에게 "새 브랜치에서 고치고 화면 캡처를 보여준 뒤 PR을 올려줘"라고 하면 됩니다.
4. 상대방이 확인하고 승인한 뒤 합치면 사이트에 반영됩니다. 문제가 생기면 그 PR의 Revert 버튼으로 되돌립니다.

## 디자인 바꾸기

이용자는 "디자인 고르기"에서 디자인을 고르고, 고른 디자인은 그 기기에 저장됩니다. 디자인 하나를 추가하려면 두 곳을 고칩니다.

1. `design/theme.css`에 `[data-design="이름"]` 묶음을 하나 추가합니다. 이미지는 `design/` 폴더에 넣습니다.
2. `index.html`의 "디자인 고르기"에 같은 이름으로 한 줄을 추가합니다.

## 테스트

```bash
node --test test/crypto.test.mjs
docker compose -f test/compose.yml up -d --wait && node test/e2e.mjs
```

두 번째 테스트는 실제 Supabase 로그인 서버와 API를 띄워, 서버로 가는 내용과 데이터베이스 전체에 일기 원문이 없는지 검사합니다. Docker와 Playwright가 필요합니다.
