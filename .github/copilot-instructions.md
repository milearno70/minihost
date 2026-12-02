# MiniHost: Copilot təlimatları
Layihə: ZIP-dən static saytları subdomain-də yerləşdirən mini hosting platforması (universitet layihəsi, 1 həftə).

## Stack
- Backend: C#, ASP.NET Core Web API (.NET 10), EF Core + Npgsql, JWT, Swagger
- DB: PostgreSQL (ayrı VM-də)
- Frontend: yalnız HTML5, CSS3, Vanilla JS (ES modules, Fetch API). React/Vue/jQuery istifadə etmə.
- Infra: Docker, Docker Compose, Nginx, Cloudflare Tunnel

## Qaydalar
- Controller nazik olsun, biznes məntiqi Services-də.
- Program.cs-də məntiq yazma, servis qeydiyyatı Extensions-dadır.
- API üçün DTO istifadə et, Entity-ni birbaşa qaytarma.
- Hər layihə/deployment sorğusunda OwnerId == cari istifadəçi yoxlanmalıdır, başqasının qeydi üçün 404 qaytar.
- Parollar BCrypt ilə hash olunur. Secret-ləri kodda yazma, environment variable istifadə et.
- İstifadəçi kodunu heç vaxt icra etmə, shell əmri işlətmə (yalnız static fayl kopyalanır).
- ZIP açarkən: hər entry-nin yolunu normallaşdır, hədəf qovluqdan çıxıbsa rədd et (Zip Slip), symlink rədd et, fayl sayı və açılmış ölçü limiti qoy.
- Subdomain: a-z, 0-9, tire; 3-30 simvol; reserved siyahı (www, app, api, admin, mail, ftp, root, dashboard, static, cdn); unikal və yaradıldıqdan sonra dəyişməz.
- Storage yollarını server yaradır, istifadəçi yoluna etibar etmə.
- Hər dəyişiklikdən sonra dotnet build işlət, nəticə uydurma.
