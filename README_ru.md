<p align="center"><img src="design/logos/06-lodge.png" width="96" height="96" alt=""></p>
<h1 align="center">Bobr Files</h1>
<p align="center">Файловый менеджер для macOS, созданный для разработчиков.<br>Редактируйте пути в адресной строке, копируйте их и открывайте папки в любимом терминале.</p>

<div align="center">

[![Build](https://github.com/dimared/bobr-files/actions/workflows/macos.yml/badge.svg?branch=master)](https://github.com/dimared/bobr-files/actions/workflows/macos.yml)
[![Releases](https://img.shields.io/badge/download-releases-557c16?style=flat&labelColor=30343b)](https://github.com/dimared/bobr-files/releases/latest)
![macOS 13+](https://img.shields.io/badge/macOS-13%2B-566274?style=flat&labelColor=30343b)
[![License](https://img.shields.io/badge/license-MIT-476787?style=flat&labelColor=30343b)](LICENSE)

[English](README.md) · Русский

**[Скачать для macOS](https://github.com/dimared/bobr-files/releases/latest)** · Apple silicon и Intel

</div>

![Папка проекта с предпросмотром README](docs/assets/project.png)

## Возможности

- **Пути.** Нажмите ⌘L, чтобы изменить путь. При вводе появятся подсказки с названиями папок. ⌘⇧C копирует пути ко всем выбранным файлам.
- **Терминал.** Откройте текущую папку кнопкой на панели или любую вложенную папку через контекстное меню. Терминал можно выбрать в настройках.
- **Навигация.** Открывайте проекты во вкладках macOS, добавляйте папки в избранное и фильтруйте файлы по имени.
- **Предпросмотр.** Смотрите исходный код, изображения, видео и PDF. Размер папки можно посчитать по запросу.
- **Файлы.** Перетащите файл в подпапку, чтобы переместить его. Для копирования удерживайте Option. Если имя занято, Bobr предупредит об этом.
- **Сетевые папки.** Введите `smb://server/share` в адресную строку. Если нужен пароль, его запросит macOS. Подключённые диски появятся в разделе **Volumes**.
- **Столбцы и диски.** Потяните за границу столбца, чтобы изменить ширину. Двойной щелчок вернёт исходный размер. Чтобы отключить диск, нажмите на него правой кнопкой в разделе **Volumes** и выберите **Unmount**.

![Сетевая папка SMB с группировкой по типам файлов и предпросмотром изображения](docs/assets/network.png)

## Установка

Для macOS 13 и новее. Откройте [последний релиз](https://github.com/dimared/bobr-files/releases/latest) и скачайте ZIP с пометкой `arm64` для Mac с чипом Apple или `x64` для Mac с процессором Intel. Распакуйте архив и перетащите **Bobr Files.app** в папку **Программы**.

У приложения локальная подпись (ad hoc). Если macOS не удаётся проверить разработчика, убедитесь, что скачали архив из этого репозитория, и следуйте [инструкции Apple](https://support.apple.com/ru-ru/102445).

## Обновления

Нажмите **Settings → Updates → Check Now**, чтобы проверить обновления и прочитать список изменений. Выберите **Download and install**. Когда загрузка закончится, нажмите **Restart and update**. Перед установкой Bobr проверяет подпись Sigstore и контрольную сумму ZIP. Опция **Check automatically** включает только автоматическую проверку.

Если у вас версия 1.0.0 или более ранняя, один раз установите 1.1.0 или новее вручную по инструкции выше.

## Горячие клавиши

| Клавиши | Действие |
| --- | --- |
| ⌘L | Изменить путь |
| ⌘⇧C | Скопировать пути выбранных файлов или путь текущей папки |
| ⌘T / ⌘W | Открыть или закрыть вкладку |
| ⌘[ / ⌘] | Назад или вперёд |
| ⌘↑ | На уровень выше |
| ⌘F | Фильтр по имени |
| ⌘R | Обновить список |
| ⌘, | Открыть настройки |

## Сборка из исходников

Понадобятся Xcode Command Line Tools, Git и Node.js 24.15+ (24 LTS) с npm.

```sh
git clone https://github.com/dimared/bobr-files.git
cd bobr-files
npm ci
npm run build
npm start
```

[Как запускать тесты, смотреть покрытие и собирать приложение](dev/README.md)
