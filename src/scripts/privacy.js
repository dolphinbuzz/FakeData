// Página de privacidade: segue a aparência escolhida no menu Aparência da extensão.
// O theme-boot.js já pintou com a cópia local; aqui sincroniza com chrome.storage.local e
// acompanha mudanças feitas na extensão e no sistema enquanto a página está aberta.
import { createAppearanceController } from "./ui/appearance-controller.js";

createAppearanceController().load();
