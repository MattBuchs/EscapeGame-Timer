import roomsObj from "../rooms/rooms.js";
import { dataloaded, writeFile } from "../../utils.js";
import { notification } from "../UI/notification.js";
import phrasesAutocompleteObj from "./phrasesAutocomplete.js";
import { tr as _t } from "../../translate.js";

const selectDeletePhrase = document.querySelector("#select-delete_phrase");
const deletePhraseForm = document.querySelector("#delete-phrase");

const deletePhrasesObj = {
    init() {
        deletePhraseForm.addEventListener(
            "submit",
            this.deletePhrase.bind(this)
        );
    },

    loadPhrases() {
        const indexRoom = dataloaded.findIndex(
            (el) => el.id === roomsObj.roomId
        );
        const phrases = dataloaded[indexRoom].phrases;

        selectDeletePhrase.options.length = 1;
        phrases.forEach((el) => {
            const option = document.createElement("option");
            const phraseText = typeof el === "string" ? el : el.text;
            const content = document.createTextNode(phraseText);

            option.appendChild(content);
            selectDeletePhrase.appendChild(option);
        });
    },

    deletePhrase(e) {
        e.preventDefault();

        if (selectDeletePhrase.selectedIndex === 0) return;

        const indexRoom = dataloaded.findIndex(
            (el) => el.id === roomsObj.roomId
        );
        const phrases = dataloaded[indexRoom].phrases;
        const optionSelected =
            selectDeletePhrase.options[selectDeletePhrase.selectedIndex];

        const findIndex = phrases.findIndex(
            (p) =>
                (typeof p === "string" ? p : p.text) ===
                optionSelected.textContent
        );
        dataloaded[indexRoom].phrases.splice(findIndex, 1);

        writeFile(dataloaded);

        // Supprimer de l'autocomplétion
        phrasesAutocompleteObj.removePhrase(optionSelected.textContent);

        this.loadPhrases();
        roomsObj.loadOption();

        notification(_t("msg.phraseDeleted", "La phrase a été supprimée."), "success");
    },
};

export const { loadPhrases } = deletePhrasesObj;
export default deletePhrasesObj;
